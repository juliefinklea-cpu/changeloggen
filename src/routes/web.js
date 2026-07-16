import { Router } from 'express';
import jwt from 'jsonwebtoken';
import db from '../db/schema.js';

const router = Router();
const JWT_SECRET = process.env.SESSION_SECRET || 'dev-secret-change-in-production';

// Auth middleware for web routes
function auth(req, res, next) {
  const token = req.cookies?.token;
  if (token) {
    try {
      req.user = jwt.verify(token, JWT_SECRET);
    } catch { /* not authenticated */ }
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.redirect('/');
  next();
}

// Homepage
router.get('/', auth, (req, res) => {
  res.render('index', { user: req.user || null });
});

// Dashboard
router.get('/dashboard', auth, requireAuth, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.userId);
  const sub = db.prepare('SELECT * FROM subscriptions WHERE user_id = ?').get(req.user.userId);
  const repos = db.prepare('SELECT * FROM repos WHERE user_id = ?').all(req.user.userId);
  res.render('dashboard', { user, subscription: sub, repos, currentPage: 'dashboard' });
});

// Changelog editor
router.get('/releases/:id/edit', auth, requireAuth, (req, res) => {
  const release = db.prepare(`
    SELECT r.*, repo.full_name as repo_name, repo.owner, repo.name as repo_slug
    FROM releases r JOIN repos repo ON r.repo_id = repo.id WHERE r.id = ?
  `).get(req.params.id);
  if (!release) return res.status(404).send('Release not found');
  res.render('editor', { user: req.user, release, currentPage: 'editor' });
});

// Public changelog page
router.get('/changelog/:owner/:repo', auth, async (req, res) => {
  const { owner, repo } = req.params;
  const repoInfo = db.prepare('SELECT * FROM repos WHERE owner = ? AND name = ?').get(owner, repo);
  if (!repoInfo) return res.status(404).send('No changelog found for this repository');

  const releases = db.prepare(
    "SELECT version, title, content, audience, published_at FROM releases WHERE repo_id = ? AND status = 'published' ORDER BY published_at DESC"
  ).all(repoInfo.id);

  res.render('public', { repo: repoInfo, releases });
});

// Pricing page
router.get('/pricing', auth, (req, res) => {
  res.render('pricing', { user: req.user || null, currentPage: 'pricing' });
});

export default router;