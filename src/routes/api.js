import { Router } from 'express';
import jwt from 'jsonwebtoken';
import db from '../db/schema.js';
import { getUserRepos, getCommitsBetweenTags, getTags } from '../services/github.js';
import { generateChangelog } from '../services/ai.js';

const router = Router();
const JWT_SECRET = process.env.SESSION_SECRET || 'dev-secret-change-in-production';

// Auth middleware
function auth(req, res, next) {
  const token = req.cookies?.token || req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

// Get user info
router.get('/me', auth, (req, res) => {
  const user = db.prepare('SELECT id, github_id, login, name, avatar_url, email FROM users WHERE id = ?').get(req.user.userId);
  const sub = db.prepare('SELECT * FROM subscriptions WHERE user_id = ?').get(req.user.userId);
  res.json({ user, subscription: sub });
});

// List repos
router.get('/repos', auth, async (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.userId);
  try {
    const repos = await getUserRepos(user.github_token);
    // Sync with DB
    const stmt = db.prepare('INSERT OR IGNORE INTO repos (github_id, owner, name, full_name, description, default_branch, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const repo of repos) {
      stmt.run(repo.github_id, repo.owner, repo.name, repo.full_name, repo.description, repo.default_branch, user.id);
    }
    const dbRepos = db.prepare('SELECT * FROM repos WHERE user_id = ?').all(user.id);
    res.json(dbRepos);
  } catch (error) {
    console.error('Error fetching repos:', error);
    res.status(500).json({ error: 'Failed to fetch repos' });
  }
});

// Get repo details
router.get('/repos/:id', auth, (req, res) => {
  const repo = db.prepare('SELECT * FROM repos WHERE id = ? AND user_id = ?').get(req.params.id, req.user.userId);
  if (!repo) return res.status(404).json({ error: 'Repo not found' });
  res.json(repo);
});

// List releases for a repo
router.get('/repos/:id/releases', auth, (req, res) => {
  const releases = db.prepare('SELECT * FROM releases WHERE repo_id = ? ORDER BY created_at DESC').all(req.params.id);
  res.json(releases);
});

// Get a single release
router.get('/releases/:id', auth, (req, res) => {
  const release = db.prepare('SELECT r.*, repo.full_name as repo_name FROM releases r JOIN repos repo ON r.repo_id = repo.id WHERE r.id = ?').get(req.params.id);
  if (!release) return res.status(404).json({ error: 'Release not found' });
  res.json(release);
});

// Generate a new changelog
router.post('/repos/:id/generate', auth, async (req, res) => {
  const { audience = 'developers', fromTag, toTag } = req.body;
  const repo = db.prepare('SELECT * FROM repos WHERE id = ? AND user_id = ?').get(req.params.id, req.user.userId);
  if (!repo) return res.status(404).json({ error: 'Repo not found' });

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.userId);

  try {
    const commits = await getCommitsBetweenTags(user.github_token, repo.owner, repo.name, fromTag, toTag);
    const result = await generateChangelog(commits, [], audience);

    // Save to DB
    const stmt = db.prepare(
      'INSERT INTO releases (repo_id, version, title, status, audience, content, raw_commits) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    const version = toTag || `v${Date.now()}`;
    const info = stmt.run(repo.id, version, result.summary.slice(0, 100), 'draft', audience, result.content, JSON.stringify(commits));

    res.json({
      id: info.lastInsertRowid,
      version,
      content: result.content,
      summary: result.summary,
    });
  } catch (error) {
    console.error('Generation error:', error);
    res.status(500).json({ error: 'Failed to generate changelog' });
  }
});

// Update a release (edit content, publish)
router.patch('/releases/:id', auth, (req, res) => {
  const { content, title, status, audience } = req.body;
  const release = db.prepare('SELECT * FROM releases WHERE id = ?').get(req.params.id);
  if (!release) return res.status(404).json({ error: 'Release not found' });

  const updates = [];
  const params = [];

  if (content !== undefined) { updates.push('content = ?'); params.push(content); }
  if (title !== undefined) { updates.push('title = ?'); params.push(title); }
  if (audience !== undefined) { updates.push('audience = ?'); params.push(audience); }
  if (status === 'published') {
    updates.push('status = ?');
    updates.push('published_at = datetime(\'now\')');
    params.push('published');
  } else if (status === 'draft') {
    updates.push('status = ?');
    params.push('draft');
  }
  updates.push('updated_at = datetime(\'now\')');

  if (updates.length > 1) {
    db.prepare(`UPDATE releases SET ${updates.join(', ')} WHERE id = ?`).run(...params, release.id);
  }

  const updated = db.prepare('SELECT * FROM releases WHERE id = ?').get(release.id);
  res.json(updated);
});

// Get published changelog (public)
router.get('/public/:owner/:repo', (req, res) => {
  const { owner, repo } = req.params;
  const repoInfo = db.prepare('SELECT * FROM repos WHERE owner = ? AND name = ?').get(owner, repo);
  if (!repoInfo) return res.status(404).json({ error: 'No changelogs found' });

  const releases = db.prepare('SELECT version, title, content, audience, published_at FROM releases WHERE repo_id = ? AND status = ? ORDER BY published_at DESC').all(repoInfo.id, 'published');
  res.json({ repo: repoInfo.full_name, releases });
});

export default router;