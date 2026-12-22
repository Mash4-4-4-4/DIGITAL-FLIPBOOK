import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { GridFSBucket, ObjectId } from 'mongodb';
import multer from 'multer';
import { randomBytes } from 'node:crypto';
import { BookModel, ItemModel, ShareModel, User } from './models.js';
import { authBody, bookBody, shareBody } from './validation.js';
const app = express(), port = Number(process.env.PORT ?? 3001), secret = process.env.JWT_SECRET ?? 'dev-secret-change-me';
const origin = process.env.WEB_ORIGIN ?? 'http://localhost:5173';
app.disable('x-powered-by');
app.use(helmet());
app.use(cors({ origin, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });
const uploadLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 }, fileFilter: (_req, file, done) => done(null, /^(image\/webp|video\/|audio\/)/.test(file.mimetype)) });
const getUser = async (req) => { const token = req.cookies.session; if (!token)
    return null; try {
    const payload = jwt.verify(token, secret);
    return await User.findById(payload.sub);
}
catch {
    return null;
} };
const signIn = (res, id) => res.cookie('session', jwt.sign({ sub: id }, secret, { expiresIn: '30d' }), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 30 * 86400000 });
app.post('/auth/register', authLimit, async (req, res) => { const parsed = authBody.safeParse(req.body); if (!parsed.success)
    return res.status(400).json({ error: { code: 'invalid_input', message: 'Email or password is invalid.' } }); try {
    const user = await User.create({ email: parsed.data.email, passwordHash: await bcrypt.hash(parsed.data.password, 12) });
    signIn(res, String(user._id));
    res.status(201).json({ id: String(user._id), email: user.email });
}
catch {
    res.status(409).json({ error: { code: 'account_exists', message: 'An account already uses this email.' } });
} });
app.post('/auth/login', authLimit, async (req, res) => { const parsed = authBody.safeParse(req.body); if (!parsed.success)
    return res.status(400).json({ error: { code: 'invalid_input', message: 'Email or password is invalid.' } }); const user = await User.findOne({ email: parsed.data.email.toLowerCase() }); if (!user || !await bcrypt.compare(parsed.data.password, user.passwordHash))
    return res.status(401).json({ error: { code: 'unauthorized', message: 'Email or password is incorrect.' } }); signIn(res, String(user._id)); res.json({ id: String(user._id), email: user.email }); });
app.post('/auth/logout', (_req, res) => res.clearCookie('session', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' }).sendStatus(204));
app.get('/me', async (req, res) => { const user = await getUser(req); if (!user)
    return res.status(401).json({ error: { code: 'unauthorized', message: 'Sign in required.' } }); res.json({ id: String(user._id), email: user.email }); });
app.get('/books/:id', async (req, res) => { const user = await getUser(req); if (!user)
    return res.sendStatus(401); const book = await BookModel.findOne({ id: req.params.id, ownerId: user._id }).lean(); if (!book)
    return res.sendStatus(404); res.json({ book, items: await ItemModel.find({ bookId: req.params.id, ownerId: user._id }).lean() }); });
app.put('/books/:id', async (req, res) => { const user = await getUser(req); if (!user)
    return res.sendStatus(401); const body = bookBody.safeParse(req.body); if (!body.success)
    return res.status(400).json({ error: { code: 'invalid_input', message: 'Book payload is invalid.' } }); const date = Number(body.data.book.updatedAt ?? Date.now()); const existing = await BookModel.findOne({ id: req.params.id, ownerId: user._id }); if (!existing || Number(existing.updatedAt ?? 0) <= date) {
    await BookModel.findOneAndUpdate({ id: req.params.id, ownerId: user._id }, { ...body.data.book, id: req.params.id, ownerId: user._id, updatedAt: date }, { upsert: true, new: true });
    await ItemModel.deleteMany({ bookId: req.params.id, ownerId: user._id });
    if (body.data.items.length)
        await ItemModel.insertMany(body.data.items.map(item => ({ ...item, ownerId: user._id, bookId: req.params.id })));
} res.json({ ok: true }); });
app.post('/books/:id/media', uploadLimit, upload.single('file'), async (req, res) => { const user = await getUser(req); if (!user)
    return res.sendStatus(401); if (!req.file)
    return res.status(400).json({ error: { code: 'invalid_file', message: 'Upload an image, video, or audio file.' } }); const bucket = new GridFSBucket(mongoose.connection.db); const files = await bucket.find({ 'metadata.ownerId': String(user._id) }).toArray(); const bytes = files.reduce((sum, file) => sum + file.length, 0); if (bytes + req.file.size > 40 * 1024 * 1024)
    return res.status(413).json({ error: { code: 'quota', message: 'Your 40 MB shared media limit has been reached.' } }); const id = await new Promise((resolve, reject) => { const stream = bucket.openUploadStream(req.file.originalname, { metadata: { ownerId: String(user._id), bookId: req.params.id, mimeType: req.file.mimetype } }); stream.on('finish', () => resolve(String(stream.id))); stream.on('error', reject); stream.end(req.file.buffer); }); res.status(201).json({ id }); });
app.post('/share', async (req, res) => { const user = await getUser(req); if (!user)
    return res.sendStatus(401); const parsed = shareBody.safeParse(req.body); if (!parsed.success)
    return res.status(400).json({ error: { code: 'invalid_input', message: 'Share options are invalid.' } }); const owned = await BookModel.exists({ id: parsed.data.bookId, ownerId: user._id }); if (!owned)
    return res.sendStatus(404); const token = randomBytes(24).toString('base64url'); await ShareModel.create({ ...parsed.data, ownerId: user._id, token, createdAt: Date.now() }); res.status(201).json({ token, url: `${origin}/share/${token}` }); });
app.delete('/share/:token', async (req, res) => { const user = await getUser(req); if (!user)
    return res.sendStatus(401); await ShareModel.findOneAndUpdate({ token: req.params.token, ownerId: user._id }, { revokedAt: Date.now() }); res.sendStatus(204); });
app.get('/public/:token', async (req, res) => { const link = await ShareModel.findOne({ token: req.params.token, revokedAt: { $exists: false } }).lean().exec(); if (!link)
    return res.sendStatus(404); const book = await BookModel.findOne({ id: link.bookId, ownerId: link.ownerId }).lean(); if (!book)
    return res.sendStatus(404); const filter = link.scope === 'page' ? { bookId: link.bookId, ownerId: link.ownerId, page: link.page } : link.scope === 'memory' ? { bookId: link.bookId, ownerId: link.ownerId, id: link.itemId } : { bookId: link.bookId, ownerId: link.ownerId }; res.json({ book, items: await ItemModel.find(filter).lean() }); });
app.get('/public/:token/media/:id', async (req, res) => { const link = await ShareModel.findOne({ token: req.params.token, revokedAt: { $exists: false } }).lean().exec(); if (!link || !ObjectId.isValid(req.params.id))
    return res.sendStatus(404); const itemFilter = link.scope === 'page' ? { bookId: link.bookId, ownerId: link.ownerId, page: link.page } : link.scope === 'memory' ? { bookId: link.bookId, ownerId: link.ownerId, id: link.itemId } : { bookId: link.bookId, ownerId: link.ownerId }; const item = await ItemModel.findOne({ ...itemFilter, $or: [{ mediaId: req.params.id }, { pairMediaId: req.params.id }] }); if (!item)
    return res.sendStatus(404); const bucket = new GridFSBucket(mongoose.connection.db); const meta = await bucket.find({ _id: new ObjectId(req.params.id) }).next(); if (meta?.metadata?.mimeType)
    res.type(String(meta.metadata.mimeType)); bucket.openDownloadStream(new ObjectId(req.params.id)).pipe(res); });
app.get('/health', (_req, res) => res.json({ ok: true }));
await mongoose.connect(process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/scrapbook');
app.listen(port, () => console.log(`Scrapbook API listening on ${port}`));
