import { THEMES } from '../../app/theme';
import { useBookState } from '../book/useBookState';
import { compressMedia } from '../../storage/compression';
import { db, storeMedia } from '../../storage/db';
import styles from './CoverSheet.module.css';

/** Cover and theme editor sheet: live title/tagline, four theme swatches, cover color, cover photo, full cover picture, reset. */
export function CoverSheet() {
  const book = useBookState(s => s.book);
  const setBook = useBookState(s => s.setBook);
  const setBlob = useBookState(s => s.setBlob);
  const theme = THEMES[book.themeIndex] ?? THEMES[0];

  const saveCoverImage = async (field: 'coverPhotoId' | 'coverWallId', file?: File) => {
    if (!file) return;
    const blob = await compressMedia(file);
    const id = crypto.randomUUID();
    const oldId = book[field];
    if (oldId) {
      void db().then(d => d.delete('media', oldId));
      setBlob(oldId, undefined);
    }
    await storeMedia(id, blob);
    setBlob(id, blob);
    setBook({ [field]: id });
  };

  const resetPictures = () => {
    const { coverPhotoId, coverWallId } = book;
    if (coverPhotoId) {
      void db().then(d => d.delete('media', coverPhotoId));
      setBlob(coverPhotoId, undefined);
    }
    if (coverWallId) {
      void db().then(d => d.delete('media', coverWallId));
      setBlob(coverWallId, undefined);
    }
    setBook({ coverPhotoId: undefined, coverWallId: undefined });
  };

  return (
    <div className={styles.wrap}>
      <label className={styles.field}>
        Book title
        <input
          type="text"
          maxLength={40}
          value={book.title}
          placeholder="Your Photobook"
          onChange={event => setBook({ title: event.target.value || 'Your Photobook' })}
        />
      </label>
      <label className={styles.field}>
        Cover line
        <input
          type="text"
          maxLength={40}
          value={book.tagline}
          placeholder="Tap to open"
          onChange={event => setBook({ tagline: event.target.value || 'Tap to open' })}
        />
      </label>
      <div className={styles.swatches}>
        {THEMES.map((value, index) => (
          <button
            key={index}
            aria-label={`Theme ${index + 1}`}
            style={{ background: `linear-gradient(135deg, ${value.background} 50%, ${value.cover} 50%)` }}
            onClick={() => setBook({ themeIndex: index, coverColor: undefined })}
          />
        ))}
      </div>
      <label className={styles.colorRow}>
        Cover color
        <input
          type="color"
          value={book.coverColor || theme.cover}
          onChange={event => setBook({ coverColor: event.target.value })}
        />
      </label>
      <div className={styles.row}>
        <label className={styles.fileBtn}>
          Cover photo
          <input
            hidden
            type="file"
            accept="image/*"
            onChange={event => {
              void saveCoverImage('coverPhotoId', event.target.files?.[0]);
              event.currentTarget.value = '';
            }}
          />
        </label>
        <label className={styles.fileBtn}>
          Full cover picture
          <input
            hidden
            type="file"
            accept="image/*"
            onChange={event => {
              void saveCoverImage('coverWallId', event.target.files?.[0]);
              event.currentTarget.value = '';
            }}
          />
        </label>
        <button onClick={resetPictures}>Reset pictures</button>
      </div>
    </div>
  );
}

