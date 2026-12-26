import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { Credentials } from '../schemas.js';
import { User } from '../models/User.js';
import { config } from '../config.js';

const router = Router();

// Used when the email is unknown, so a failed login takes the same time either way.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

const limiter = (limit) =>
  rateLimit({ windowMs: 15 * 60 * 1000, limit, standardHeaders: true, legacyHeaders: false });

router.post('/register', limiter(5), async (req, res, next) => {
  try {
    const { email, password } = Credentials.parse(req.body);
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({ email, passwordHash });
    res.status(201).json({ id: user.id });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Email already registered' });
    next(err);
  }
});

router.post('/login', limiter(10), async (req, res, next) => {
  try {
    const { email, password } = Credentials.parse(req.body);
    const user = await User.findOne({ email }).select('+passwordHash');
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) return res.status(401).json({ error: 'Invalid email or password' });

    const token = jwt.sign({ sub: user.id }, config.JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: '1h',
    });
    res.json({ token });
  } catch (err) {
    next(err);
  }
});

export default router;
