"""Incremental Google Drive -> sticker-packs/packs/ die-cut WebP sticker pipeline.

Mirrors a Google Drive root folder hierarchy recursively into
``sticker-packs/packs/<category>/<sub-folder>/`` using clean slugified names.
For each new, modified, or missing image:
  - Preserves existing transparency (RGBA with transparent pixels) cleanly.
  - Applies a clean circular alpha mask for CD/vinyl folders.
  - Otherwise removes the background locally with ``rembg`` (ONNX), adds a
    white die-cut border (~6-10 px scaled to sticker size) and soft drop shadow,
    trims excess transparent padding, resizes to max 512 px, and saves as a
    transparent WebP (quality=85).
Temporary raw downloads are deleted immediately after processing.

Run on Windows using your real Python executable (avoid the Store alias):
    C:\\Users\\DELL\\AppData\\Local\\Python\\bin\\python.exe scripts\\sync_stickers.py
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
import tempfile
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import InstalledAppFlow
from googleapiclient.discovery import build
from googleapiclient.http import MediaIoBaseDownload
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------
ROOT_DRIVE_FOLDER_ID = "1fWutU7Q0TMW2viVopGw59NBb3zyx7_o9"
SCOPES = ["https://www.googleapis.com/auth/drive.readonly"]

MAX_IMAGE_SIZE = 512
WEBP_QUALITY = 85
IMAGE_EXTENSIONS = {".webp", ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".tif", ".tiff"}

# Circular alpha mask settings for CD/vinyl packs (disable via --no-disc-mask)
APPLY_DISC_MASK = True
DISC_FOLDER_SLUGS = {"cd", "cds", "vinyl", "vinyls", "disc", "discs", "record", "records"}

# Die-cut sticker border & shadow settings (relative to MAX_IMAGE_SIZE=512)
STICKER_BORDER_MIN_PX = 6
STICKER_BORDER_MAX_PX = 10
STICKER_SHADOW_BLUR = 6
STICKER_SHADOW_OFFSET = (2, 4)
STICKER_SHADOW_COLOR = (20, 16, 24, 95)
REMBG_MODEL_NAME = "u2net"

# Paths (Windows-safe via pathlib.Path)
REPO_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = REPO_ROOT / "scripts"
CREDENTIALS_PATH = SCRIPTS_DIR / "credentials.json"
TOKEN_PATH = SCRIPTS_DIR / "token.json"
STATE_PATH = SCRIPTS_DIR / "sync_state.json"
STICKER_PACKS_DIR = REPO_ROOT / "sticker-packs"
PACKS_DIR = STICKER_PACKS_DIR / "packs"
PACKS_INDEX_PATH = PACKS_DIR / "index.json"
ROOT_INDEX_PATH = STICKER_PACKS_DIR / "index.json"

FOLDER_MIME = "application/vnd.google-apps.folder"
SHORTCUT_MIME = "application/vnd.google-apps.shortcut"

INSTALL_HINT = (
    'C:\\Users\\DELL\\AppData\\Local\\Python\\bin\\python.exe -m pip install "rembg[cpu]"'
)

_rembg_remove: Any = None
_rembg_session: Any = None


def slugify(text: str, fallback: str = "item") -> str:
    """Turn a folder or file name into a clean URL- and filesystem-safe slug.

    Removes apostrophes before splitting so names like ``cd's`` become ``cds``
    instead of ``cd-s``.
    """
    normalized = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    without_apostrophes = re.sub(r"['’`]", "", normalized.lower())
    slug = re.sub(r"[^a-z0-9]+", "-", without_apostrophes).strip("-")
    return slug or fallback


def human_label(name: str) -> str:
    """Produce a readable label from a filename or folder name."""
    stem = Path(name).stem if "." in name else name
    cleaned = re.sub(r"[_\-]+", " ", stem).strip()
    return re.sub(r"\s+", " ", cleaned) or stem


def utc_now_iso() -> str:
    """Return the current UTC timestamp in ISO-8601 format."""
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def authenticate() -> Credentials:
    """Run OAuth 2.0 Desktop flow with credentials.json and cache scripts/token.json."""
    creds: Credentials | None = None
    if TOKEN_PATH.exists():
        creds = Credentials.from_authorized_user_file(str(TOKEN_PATH), SCOPES)

    if not creds or not creds.valid:
        if creds and creds.expired and creds.refresh_token:
            creds.refresh(Request())
        else:
            if not CREDENTIALS_PATH.exists():
                raise FileNotFoundError(
                    f"Missing OAuth client file: {CREDENTIALS_PATH}\n"
                    "Download a Desktop App OAuth JSON from Google Cloud Console and save it there."
                )
            flow = InstalledAppFlow.from_client_secrets_file(str(CREDENTIALS_PATH), SCOPES)
            creds = flow.run_local_server(port=0)

        SCRIPTS_DIR.mkdir(parents=True, exist_ok=True)
        TOKEN_PATH.write_text(creds.to_json(), encoding="utf-8")

    return creds


def load_sync_state() -> dict[str, Any]:
    """Load scripts/sync_state.json, returning an empty state if missing or unreadable."""
    if STATE_PATH.exists():
        try:
            data = json.loads(STATE_PATH.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("files"), dict):
                return data
        except (json.JSONDecodeError, OSError):
            pass
    return {"rootFolderId": ROOT_DRIVE_FOLDER_ID, "lastSyncAt": None, "files": {}}


def save_sync_state(state: dict[str, Any]) -> None:
    """Persist scripts/sync_state.json atomically."""
    SCRIPTS_DIR.mkdir(parents=True, exist_ok=True)
    tmp_path = STATE_PATH.with_suffix(".json.tmp")
    tmp_path.write_text(json.dumps(state, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    tmp_path.replace(STATE_PATH)


def list_drive_children(service: Any, folder_id: str) -> list[dict[str, Any]]:
    """List all non-trashed children of a Drive folder across all pages."""
    items: list[dict[str, Any]] = []
    page_token: str | None = None
    query = f"'{folder_id}' in parents and trashed = false"

    while True:
        response = (
            service.files()
            .list(
                q=query,
                pageSize=100,
                fields=(
                    "nextPageToken, "
                    "files(id, name, mimeType, modifiedTime, shortcutDetails(targetId, targetMimeType))"
                ),
                pageToken=page_token,
                supportsAllDrives=True,
                includeItemsFromAllDrives=True,
            )
            .execute()
        )
        items.extend(response.get("files", []))
        page_token = response.get("nextPageToken")
        if not page_token:
            break

    return items


def walk_drive_tree(
    service: Any,
    folder_id: str,
    raw_parts: tuple[str, ...] = (),
    slug_parts: tuple[str, ...] = (),
    visited: set[str] | None = None,
) -> tuple[list[dict[str, Any]], set[tuple[str, ...]]]:
    """Recursively collect image files and folder paths under the Drive root folder."""
    if visited is None:
        visited = set()
    if folder_id in visited:
        return [], set()
    visited.add(folder_id)

    images: list[dict[str, Any]] = []
    folders: set[tuple[str, ...]] = set()
    if slug_parts:
        folders.add(slug_parts)

    for entry in list_drive_children(service, folder_id):
        mime = entry.get("mimeType", "")
        entry_id = entry["id"]
        name = entry.get("name", "unnamed")

        if mime == SHORTCUT_MIME:
            details = entry.get("shortcutDetails") or {}
            target_id = details.get("targetId")
            target_mime = details.get("targetMimeType", "")
            if not target_id:
                continue
            entry_id = target_id
            mime = target_mime

        if mime == FOLDER_MIME:
            child_raw = (*raw_parts, name)
            child_slug = (*slug_parts, slugify(name, fallback="pack"))
            child_images, child_folders = walk_drive_tree(
                service, entry_id, child_raw, child_slug, visited
            )
            images.extend(child_images)
            folders.update(child_folders)
            continue

        ext = Path(name).suffix.lower()
        if mime.startswith("image/") or ext in IMAGE_EXTENSIONS:
            images.append(
                {
                    "id": entry_id,
                    "name": name,
                    "mimeType": mime,
                    "modifiedTime": entry.get("modifiedTime", ""),
                    "rawParts": raw_parts,
                    "slugParts": slug_parts,
                }
            )

    return images, folders


def download_drive_file(service: Any, file_id: str, dest: Path) -> None:
    """Download a single Drive file into a temporary local path."""
    request = service.files().get_media(fileId=file_id, supportsAllDrives=True)
    with dest.open("wb") as handle:
        downloader = MediaIoBaseDownload(handle, request)
        done = False
        while not done:
            _, done = downloader.next_chunk()


# ---------------------------------------------------------------------------
# Image processing: transparency detection, rembg cutout, die-cut styling
# ---------------------------------------------------------------------------
def get_rembg() -> tuple[Any, Any]:
    """Lazily initialize and reuse a single rembg ONNX session for the whole sync."""
    global _rembg_remove, _rembg_session
    if _rembg_remove is None:
        try:
            from rembg import new_session, remove  # type: ignore[import-not-found]
        except ImportError as exc:
            raise RuntimeError(
                "rembg is required for automatic background removal.\n"
                f"Install it with:\n    {INSTALL_HINT}"
            ) from exc
        _rembg_remove = remove
        _rembg_session = new_session(REMBG_MODEL_NAME)
    return _rembg_remove, _rembg_session


def has_meaningful_transparency(image: Image.Image) -> bool:
    """Return True if an RGBA image already contains transparent cutout pixels."""
    if image.mode not in ("RGBA", "LA") and "transparency" not in image.info:
        return False
    rgba = image.convert("RGBA")
    alpha = rgba.getchannel("A")
    hist = alpha.histogram()
    total = rgba.width * rgba.height
    if total == 0:
        return False
    transparent_pixels = sum(hist[:245])
    # Require >= 0.5% transparent pixels to ignore stray single-pixel alpha artifacts.
    return (transparent_pixels / total) >= 0.005


def trim_transparent(image: Image.Image, alpha_threshold: int = 10, padding: int = 0) -> Image.Image:
    """Crop excess transparent border around an RGBA image."""
    rgba = image.convert("RGBA")
    alpha = rgba.getchannel("A")
    mask = alpha.point(lambda p: 255 if p > alpha_threshold else 0)
    bbox = mask.getbbox()
    if not bbox:
        return rgba
    left = max(0, bbox[0] - padding)
    top = max(0, bbox[1] - padding)
    right = min(rgba.width, bbox[2] + padding)
    bottom = min(rgba.height, bbox[3] + padding)
    return rgba.crop((left, top, right, bottom))


def apply_circular_mask(image: Image.Image) -> Image.Image:
    """Apply an anti-aliased circular alpha mask (4x supersampled) centered on the disc."""
    rgba = image.convert("RGBA")
    width, height = rgba.size

    # Center-crop nearly square discs so rotating CD stickers spin smoothly around their center.
    if width != height and 0.85 <= (width / max(1, height)) <= 1.15:
        side = min(width, height)
        left = (width - side) // 2
        top = (height - side) // 2
        rgba = rgba.crop((left, top, left + side, top + side))
        width, height = rgba.size

    diameter = min(width, height)
    scale = 4
    mask_hi = Image.new("L", (width * scale, height * scale), 0)
    draw = ImageDraw.Draw(mask_hi)
    offset_x = ((width - diameter) // 2) * scale
    offset_y = ((height - diameter) // 2) * scale
    draw.ellipse(
        (offset_x, offset_y, offset_x + diameter * scale - 1, offset_y + diameter * scale - 1),
        fill=255,
    )
    mask = mask_hi.resize((width, height), Image.Resampling.LANCZOS)
    combined_alpha = ImageChops.multiply(rgba.getchannel("A"), mask)
    rgba.putalpha(combined_alpha)
    return rgba


def dilate_alpha_round(alpha: Image.Image, radius: int) -> Image.Image:
    """Dilate an alpha mask smoothly with rounded corners for a clean die-cut sticker edge."""
    # Iterative small-radius MaxFilter steps + blur threshold approximates a true circular dilation.
    mask = alpha.point(lambda p: 255 if p > 24 else 0)
    remaining = max(1, radius)
    while remaining > 0:
        step = min(remaining, 3)
        mask = mask.filter(ImageFilter.MaxFilter(size=step * 2 + 1))
        remaining -= step
    softened = mask.filter(ImageFilter.GaussianBlur(radius=max(1.0, radius * 0.25)))
    # Smooth anti-aliased edge around threshold 110.
    return softened.point(lambda p: 0 if p < 80 else (255 if p > 140 else int((p - 80) * 255 / 60)))


def style_die_cut_sticker(cutout: Image.Image) -> Image.Image:
    """Add a white die-cut border (~6-10 px scaled to 512 px) and soft drop shadow to a cutout."""
    trimmed = trim_transparent(cutout, alpha_threshold=12, padding=0)
    # Estimate border width relative to target 512 px sticker size.
    border_px = max(
        STICKER_BORDER_MIN_PX,
        min(STICKER_BORDER_MAX_PX, round(MAX_IMAGE_SIZE * 0.016)),
    )
    pad = border_px + STICKER_SHADOW_BLUR * 2 + max(abs(STICKER_SHADOW_OFFSET[0]), abs(STICKER_SHADOW_OFFSET[1])) + 4

    inner_limit = max(64, MAX_IMAGE_SIZE - pad * 2)
    working = trimmed.copy()
    working.thumbnail((inner_limit, inner_limit), Image.Resampling.LANCZOS)

    canvas_w = working.width + pad * 2
    canvas_h = working.height + pad * 2

    subject_layer = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    subject_layer.paste(working, (pad, pad), working)

    border_mask = dilate_alpha_round(subject_layer.getchannel("A"), border_px)
    white_border = Image.new("RGBA", (canvas_w, canvas_h), (255, 255, 255, 255))
    white_border.putalpha(border_mask)

    # Soft drop shadow behind the white border.
    shadow_alpha = Image.new("L", (canvas_w, canvas_h), 0)
    shadow_alpha.paste(border_mask, STICKER_SHADOW_OFFSET)
    shadow_alpha = shadow_alpha.filter(ImageFilter.GaussianBlur(radius=STICKER_SHADOW_BLUR))
    # Scale shadow opacity down smoothly.
    shadow_scale = STICKER_SHADOW_COLOR[3] / 255.0
    shadow_alpha = shadow_alpha.point(lambda p: int(p * shadow_scale))
    shadow_layer = Image.new(
        "RGBA",
        (canvas_w, canvas_h),
        (STICKER_SHADOW_COLOR[0], STICKER_SHADOW_COLOR[1], STICKER_SHADOW_COLOR[2], 255),
    )
    shadow_layer.putalpha(shadow_alpha)

    composed = Image.alpha_composite(shadow_layer, white_border)
    composed = Image.alpha_composite(composed, subject_layer)
    final = trim_transparent(composed, alpha_threshold=4, padding=2)
    final.thumbnail((MAX_IMAGE_SIZE, MAX_IMAGE_SIZE), Image.Resampling.LANCZOS)
    return final


def remove_background_local(image: Image.Image) -> Image.Image:
    """Run local ONNX background removal via rembg on an RGBA Pillow image."""
    remove_fn, session = get_rembg()
    # Downscale oversized photos before ONNX inference for speed and low memory use.
    source = image.convert("RGBA")
    source.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
    result = remove_fn(source, session=session)
    if isinstance(result, Image.Image):
        return result.convert("RGBA")
    from io import BytesIO

    return Image.open(BytesIO(result)).convert("RGBA")


def convert_to_sticker_webp(
    raw_path: Path,
    out_path: Path,
    *,
    is_disc: bool,
    use_rembg: bool,
) -> tuple[tuple[int, int], str]:
    """Convert raw image to transparent WebP sticker (max 512 px, quality 85).

    Returns ``((width, height), mode_label)`` describing which pipeline branch ran.
    """
    with Image.open(raw_path) as opened:
        already_transparent = has_meaningful_transparency(opened)
        image = ImageOps.exif_transpose(opened).convert("RGBA")

        if is_disc:
            image.thumbnail((MAX_IMAGE_SIZE, MAX_IMAGE_SIZE), Image.Resampling.LANCZOS)
            processed = apply_circular_mask(image)
            mode_label = "disc mask"
        elif already_transparent:
            processed = trim_transparent(image, alpha_threshold=8, padding=2)
            processed.thumbnail((MAX_IMAGE_SIZE, MAX_IMAGE_SIZE), Image.Resampling.LANCZOS)
            mode_label = "preserved alpha"
        elif use_rembg:
            cutout = remove_background_local(image)
            processed = style_die_cut_sticker(cutout)
            mode_label = "rembg die-cut"
        else:
            processed = image
            processed.thumbnail((MAX_IMAGE_SIZE, MAX_IMAGE_SIZE), Image.Resampling.LANCZOS)
            mode_label = "resized only"

        out_path.parent.mkdir(parents=True, exist_ok=True)
        processed.save(out_path, format="WEBP", quality=WEBP_QUALITY, method=6)
        return processed.size, mode_label


# ---------------------------------------------------------------------------
# Path resolution & manifest generation
# ---------------------------------------------------------------------------
def resolve_output_filename(
    drive_file: dict[str, Any],
    used_stems: dict[str, set[str]],
    prev_entry: dict[str, Any] | None,
) -> str:
    """Choose a collision-safe slugified ``.webp`` filename inside its pack folder."""
    folder_key = "/".join(drive_file["slugParts"])
    folder_used = used_stems.setdefault(folder_key, set())

    if prev_entry and prev_entry.get("folderPath") == folder_key:
        prev_name = Path(prev_entry["localPath"]).name
        stem = Path(prev_name).stem
        if stem not in folder_used:
            folder_used.add(stem)
            return prev_name

    base_stem = slugify(Path(drive_file["name"]).stem, fallback=drive_file["id"][:8].lower())
    candidate = base_stem
    if candidate in folder_used:
        candidate = f"{base_stem}-{drive_file['id'][:6].lower()}"
    folder_used.add(candidate)
    return f"{candidate}.webp"


def is_disc_folder(slug_parts: tuple[str, ...]) -> bool:
    """Return True if any segment of a folder path represents CDs or vinyl discs."""
    return any(part in DISC_FOLDER_SLUGS for part in slug_parts)


def read_image_aspect(path: Path) -> str:
    """Read pixel dimensions of an image file and format as ``W:H``."""
    try:
        with Image.open(path) as img:
            return f"{img.width}:{img.height}"
    except OSError:
        return "1:1"


def build_tags(rel_parts: tuple[str, ...], stem: str) -> list[str]:
    """Derive clean, deduplicated filter tags from folder hierarchy and filename."""
    tags: list[str] = []
    seen: set[str] = set()
    for token in [*rel_parts, *stem.split("-")]:
        cleaned = token.strip().lower()
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            tags.append(cleaned)
    return tags


def update_pack_manifest(
    pack_dir: Path,
    drive_index_by_src: dict[str, dict[str, Any]],
) -> dict[str, Any] | None:
    """Generate or incrementally update ``manifest.json`` inside a pack folder under ``sticker-packs/packs/``.

    Preserves existing stickers and custom metadata (``id``, ``screen``, ``w``,
    ``width``, ``aspect``, ``defaultWidth``) already recorded in the manifest.
    """
    image_files = sorted(
        p for p in pack_dir.iterdir() if p.is_file() and p.suffix.lower() in {".webp", ".png"}
    )
    if not image_files:
        return None

    rel_parts = pack_dir.relative_to(PACKS_DIR).parts
    category = rel_parts[0] if rel_parts else "general"
    sub_category = "/".join(rel_parts[1:]) if len(rel_parts) > 1 else None
    pack_id = "/".join(rel_parts)
    pack_label = human_label(rel_parts[-1])

    manifest_path = pack_dir / "manifest.json"
    existing_manifest: dict[str, Any] = {}
    existing_by_src: dict[str, dict[str, Any]] = {}
    if manifest_path.exists():
        try:
            existing_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            for item in existing_manifest.get("items", []):
                if isinstance(item, dict) and isinstance(item.get("src"), str):
                    existing_by_src[item["src"].replace("\\", "/")] = item
        except (json.JSONDecodeError, OSError):
            existing_manifest = {}

    items: list[dict[str, Any]] = []
    for image_path in image_files:
        # Keep `packs/...` prefix so existing web app fetches (`/${sticker.src}`) resolve cleanly.
        rel_from_packs = image_path.relative_to(PACKS_DIR).as_posix()
        src_key = f"packs/{rel_from_packs}"
        repo_rel = f"sticker-packs/packs/{rel_from_packs}"
        prev = existing_by_src.get(src_key) or existing_by_src.get(rel_from_packs)
        drive_meta = drive_index_by_src.get(repo_rel)
        file_mtime = (
            datetime.fromtimestamp(image_path.stat().st_mtime, tz=timezone.utc)
            .isoformat()
            .replace("+00:00", "Z")
        )
        updated_at = (drive_meta or {}).get("modifiedTime") or (prev or {}).get("updatedAt") or file_mtime

        if prev:
            item = dict(prev)
            item["src"] = src_key
            item.setdefault("packId", pack_id)
            item.setdefault("category", category)
            item.setdefault("subCategory", sub_category)
            item.setdefault("tags", build_tags(rel_parts, image_path.stem))
            item.setdefault("aspect", read_image_aspect(image_path))
            item["updatedAt"] = updated_at
            if drive_meta:
                item["driveId"] = drive_meta["id"]
            items.append(item)
            continue

        label_source = drive_meta["name"] if drive_meta else image_path.name
        entry: dict[str, Any] = {
            "id": f"{'-'.join(rel_parts)}-{image_path.stem}",
            "packId": pack_id,
            "label": human_label(label_source),
            "src": src_key,
            "aspect": read_image_aspect(image_path),
            "category": category,
            "subCategory": sub_category,
            "tags": build_tags(rel_parts, image_path.stem),
            "updatedAt": updated_at,
        }
        if drive_meta:
            entry["driveId"] = drive_meta["id"]
        items.append(entry)

    manifest_data: dict[str, Any] = {
        "id": existing_manifest.get("id") or pack_id,
        "label": existing_manifest.get("label") or pack_label,
        "category": category,
        "subCategory": sub_category,
        "version": int(existing_manifest.get("version", 1)),
        "updatedAt": utc_now_iso(),
        "items": items,
    }
    if "defaultWidth" in existing_manifest:
        manifest_data["defaultWidth"] = existing_manifest["defaultWidth"]

    manifest_path.write_text(
        json.dumps(manifest_data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    return {
        "id": manifest_data["id"],
        "label": manifest_data["label"],
        "category": category,
        "subCategory": sub_category,
        "version": manifest_data["version"],
        "count": len(items),
        "manifest": manifest_path.relative_to(PACKS_DIR).as_posix(),
        "path": "/".join(rel_parts),
        **({"defaultWidth": manifest_data["defaultWidth"]} if "defaultWidth" in manifest_data else {}),
    }


def rebuild_all_manifests_and_index(state: dict[str, Any]) -> tuple[int, int]:
    """Update every ``manifest.json`` under ``sticker-packs/packs/`` and regenerate index trees."""
    PACKS_DIR.mkdir(parents=True, exist_ok=True)
    drive_index_by_src: dict[str, dict[str, Any]] = {}
    for meta in state.get("files", {}).values():
        if isinstance(meta, dict) and meta.get("localPath"):
            drive_index_by_src[str(meta["localPath"]).replace("\\", "/")] = meta

    pack_dirs = sorted(
        {
            p.parent
            for p in PACKS_DIR.rglob("*")
            if p.is_file() and p.suffix.lower() in {".webp", ".png"}
        }
    )

    flat_packs: list[dict[str, Any]] = []
    tree_root: dict[str, Any] = {"children": {}}

    for pack_dir in pack_dirs:
        if pack_dir == PACKS_DIR:
            continue
        summary = update_pack_manifest(pack_dir, drive_index_by_src)
        if not summary:
            continue
        flat_packs.append(summary)

        parts = Path(summary["path"]).parts
        node = tree_root
        for idx, segment in enumerate(parts):
            children = node["children"]
            if segment not in children:
                children[segment] = {
                    "id": "/".join(parts[: idx + 1]),
                    "label": human_label(segment),
                    "path": "/".join(parts[: idx + 1]),
                    "count": 0,
                    "children": {},
                }
            node = children[segment]
            node["count"] += summary["count"]
        node["manifest"] = summary["manifest"]
        node["label"] = summary["label"]
        node["version"] = summary["version"]

    def serialize_tree(node_map: dict[str, Any], prefix: str = "") -> list[dict[str, Any]]:
        result: list[dict[str, Any]] = []
        for key in sorted(node_map.keys()):
            raw = node_map[key]
            serialized: dict[str, Any] = {
                "id": raw["id"],
                "label": raw["label"],
                "path": f"{prefix}{raw['path']}",
                "count": raw["count"],
            }
            if "manifest" in raw:
                serialized["manifest"] = f"{prefix}{raw['manifest']}"
            if "version" in raw:
                serialized["version"] = raw["version"]
            if raw["children"]:
                serialized["children"] = serialize_tree(raw["children"], prefix)
            result.append(serialized)
        return result

    updated_at = utc_now_iso()

    # 1. Write sticker-packs/packs/index.json (paths relative to sticker-packs/packs/)
    packs_index = {
        "updatedAt": updated_at,
        "packs": flat_packs,
        "tree": serialize_tree(tree_root["children"]),
    }
    PACKS_INDEX_PATH.write_text(
        json.dumps(packs_index, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )

    # 2. Keep sticker-packs/index.json mirrored with `packs/`-prefixed paths for existing callers
    root_packs = [
        {**entry, "manifest": f"packs/{entry['manifest']}", "path": f"packs/{entry['path']}"}
        for entry in flat_packs
    ]
    root_index = {
        "updatedAt": updated_at,
        "packs": root_packs,
        "tree": serialize_tree(tree_root["children"], prefix="packs/"),
    }
    ROOT_INDEX_PATH.write_text(
        json.dumps(root_index, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    return len(flat_packs), sum(p["count"] for p in flat_packs)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Incrementally sync Google Drive stickers into sticker-packs/packs/ as die-cut WebP."
    )
    parser.add_argument(
        "--folder-id",
        default=ROOT_DRIVE_FOLDER_ID,
        help="Google Drive root folder ID to mirror.",
    )
    parser.add_argument(
        "--no-disc-mask",
        action="store_true",
        help="Disable circular alpha masking on CD/vinyl folders.",
    )
    parser.add_argument(
        "--no-rembg",
        action="store_true",
        help="Skip rembg background removal and die-cut border styling.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="List files that would be downloaded and processed without writing anything.",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    disc_mask_enabled = APPLY_DISC_MASK and not args.no_disc_mask
    use_rembg = not args.no_rembg

    print(f"Authenticating with Google Drive ({CREDENTIALS_PATH.name})...")
    creds = authenticate()
    service = build("drive", "v3", credentials=creds, cache_discovery=False)

    print(f"Scanning Drive folder {args.folder_id} recursively...")
    drive_images, drive_folders = walk_drive_tree(service, args.folder_id)
    print(f"Found {len(drive_images)} image(s) across {len(drive_folders)} folder(s).")

    state = load_sync_state()
    state["rootFolderId"] = args.folder_id
    state_files: dict[str, dict[str, Any]] = state.setdefault("files", {})

    used_stems: dict[str, set[str]] = {}
    to_sync: list[tuple[dict[str, Any], Path, str]] = []
    skipped = 0

    for drive_file in drive_images:
        file_id = drive_file["id"]
        folder_rel = "/".join(drive_file["slugParts"])
        prev = state_files.get(file_id)
        out_name = resolve_output_filename(drive_file, used_stems, prev)
        out_path = PACKS_DIR.joinpath(*drive_file["slugParts"], out_name)
        rel_local = out_path.relative_to(REPO_ROOT).as_posix()

        unchanged = (
            prev is not None
            and prev.get("modifiedTime") == drive_file["modifiedTime"]
            and prev.get("folderPath") == folder_rel
            and prev.get("localPath") == rel_local
            and out_path.exists()
        )
        if unchanged:
            skipped += 1
            continue
        to_sync.append((drive_file, out_path, rel_local))

    print(f"Incremental diff: {len(to_sync)} to download/process, {skipped} unchanged (skipped).")

    if args.dry_run:
        for drive_file, _, rel_local in to_sync:
            drive_path = "/".join([*drive_file["rawParts"], drive_file["name"]])
            print(f"  [DRY RUN] {drive_path} -> {rel_local}")
        return 0

    for slug_parts in sorted(drive_folders):
        PACKS_DIR.joinpath(*slug_parts).mkdir(parents=True, exist_ok=True)

    downloaded = 0
    failed = 0
    if to_sync:
        temp_dir = Path(tempfile.mkdtemp(prefix="scrapbook_sync_"))
        try:
            for idx, (drive_file, out_path, rel_local) in enumerate(to_sync, start=1):
                drive_path = "/".join([*drive_file["rawParts"], drive_file["name"]])
                raw_suffix = Path(drive_file["name"]).suffix.lower() or ".bin"
                raw_temp = temp_dir / f"{drive_file['id']}{raw_suffix}"
                use_mask = disc_mask_enabled and is_disc_folder(drive_file["slugParts"])
                print(f"  [{idx}/{len(to_sync)}] {drive_path} -> {rel_local}")
                try:
                    download_drive_file(service, drive_file["id"], raw_temp)
                    _, mode_label = convert_to_sticker_webp(
                        raw_temp, out_path, is_disc=use_mask, use_rembg=use_rembg
                    )
                    print(f"      converted ({mode_label})")
                    state_files[drive_file["id"]] = {
                        "id": drive_file["id"],
                        "name": drive_file["name"],
                        "modifiedTime": drive_file["modifiedTime"],
                        "drivePath": drive_path,
                        "folderPath": "/".join(drive_file["slugParts"]),
                        "localPath": rel_local,
                    }
                    downloaded += 1
                except Exception as exc:
                    failed += 1
                    print(f"    ! Failed: {exc}", file=sys.stderr)
                finally:
                    if raw_temp.exists():
                        raw_temp.unlink()
        finally:
            shutil.rmtree(temp_dir, ignore_errors=True)

    state["lastSyncAt"] = utc_now_iso()
    save_sync_state(state)

    pack_count, total_stickers = rebuild_all_manifests_and_index(state)
    print(
        f"Done. Synced: {downloaded}, skipped: {skipped}, failed: {failed}. "
        f"Updated {pack_count} pack manifest(s) ({total_stickers} total stickers), "
        f"{PACKS_INDEX_PATH.relative_to(REPO_ROOT).as_posix()}, and "
        f"{ROOT_INDEX_PATH.relative_to(REPO_ROOT).as_posix()}."
    )
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
