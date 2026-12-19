import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, 'data');
const SECTIONS_DIR = path.join(DATA_DIR, 'بيانات_الأقسام');
const DB_FILE_PATH = path.join(DATA_DIR, 'al_edara_database.db');
const DB_BACKUP_PATH = path.join(DATA_DIR, 'al_edara_database.bak.db');
const DB_TEMP_PATH = path.join(DATA_DIR, 'al_edara_database.db.tmp');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(SECTIONS_DIR)) {
    fs.mkdirSync(SECTIONS_DIR, { recursive: true });
  }
}

function isValidSqliteBuffer(buf: Buffer): boolean {
  if (!buf || buf.length < 16) return false;
  return buf.subarray(0, 15).toString('utf8') === 'SQLite format 3';
}

async function startServer() {
  ensureDataDir();

  const app = express();

  // Status endpoint for permanent disk storage check
  app.get('/api/storage/status', (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      ensureDataDir();
      if (fs.existsSync(DB_FILE_PATH)) {
        const stats = fs.statSync(DB_FILE_PATH);
        res.json({
          exists: true,
          filePath: DB_FILE_PATH,
          sizeBytes: stats.size,
          updatedAt: stats.mtimeMs,
          updatedAtIso: stats.mtime.toISOString(),
        });
      } else {
        res.json({
          exists: false,
          filePath: DB_FILE_PATH,
          sizeBytes: 0,
          updatedAt: 0,
        });
      }
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Storage status error' });
    }
  });

  // Load permanent SQLite database binary from device disk
  app.get('/api/storage/db', (_req, res) => {
    try {
      ensureDataDir();
      if (!fs.existsSync(DB_FILE_PATH)) {
        if (fs.existsSync(DB_BACKUP_PATH)) {
          const bak = fs.readFileSync(DB_BACKUP_PATH);
          if (isValidSqliteBuffer(bak)) {
            const bakStats = fs.statSync(DB_BACKUP_PATH);
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('X-Db-Updated-At', String(bakStats.mtimeMs));
            res.send(bak);
            return;
          }
        }
        res.status(404).json({ error: 'Database file not found on disk' });
        return;
      }

      const data = fs.readFileSync(DB_FILE_PATH);
      if (!isValidSqliteBuffer(data)) {
        // Fallback to backup copy if primary was somehow damaged
        if (fs.existsSync(DB_BACKUP_PATH)) {
          const bak = fs.readFileSync(DB_BACKUP_PATH);
          if (isValidSqliteBuffer(bak)) {
            const bakStats = fs.statSync(DB_BACKUP_PATH);
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('X-Db-Updated-At', String(bakStats.mtimeMs));
            res.send(bak);
            return;
          }
        }
        res.status(500).json({ error: 'Stored database file is invalid' });
        return;
      }

      const stats = fs.statSync(DB_FILE_PATH);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Db-Updated-At', String(stats.mtimeMs));
      res.send(data);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to read database file' });
    }
  });

  // Save SQLite database binary atomically to permanent disk file
  app.post(
    '/api/storage/db',
    express.raw({ type: ['application/octet-stream', 'application/x-sqlite3', '*/*'], limit: '100mb' }),
    (req, res) => {
      try {
        ensureDataDir();
        const body = req.body;
        const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);

        if (!isValidSqliteBuffer(buf)) {
          res.status(400).json({ error: 'Invalid SQLite database binary payload' });
          return;
        }

        // Keep safety copy of previous valid file without overwriting it with a corrupted one
        if (fs.existsSync(DB_FILE_PATH)) {
          try {
            const prev = fs.readFileSync(DB_FILE_PATH);
            if (isValidSqliteBuffer(prev)) {
              fs.copyFileSync(DB_FILE_PATH, DB_BACKUP_PATH);
            }
          } catch (_) {
            // Non-fatal
          }
        }

        // Atomic write via temporary file then rename
        fs.writeFileSync(DB_TEMP_PATH, buf);
        fs.renameSync(DB_TEMP_PATH, DB_FILE_PATH);

        const stats = fs.statSync(DB_FILE_PATH);
        res.json({
          ok: true,
          filePath: DB_FILE_PATH,
          sizeBytes: stats.size,
          updatedAt: stats.mtimeMs,
          updatedAtIso: stats.mtime.toISOString(),
        });
      } catch (err: any) {
        console.error('Disk persist error:', err);
        res.status(500).json({ error: err?.message || 'Failed to persist database to disk' });
      }
    }
  );

  // Inspect per-section storage files on disk
  app.get('/api/storage/sections', (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      ensureDataDir();
      const entries = fs.readdirSync(SECTIONS_DIR, { withFileTypes: true });
      const files = entries
        .filter((e) => e.isFile() && e.name.endsWith('.json'))
        .map((e) => {
          const full = path.join(SECTIONS_DIR, e.name);
          const stats = fs.statSync(full);
          return {
            fileName: e.name,
            sizeBytes: stats.size,
            updatedAtIso: stats.mtime.toISOString(),
          };
        });
      res.json({
        exists: true,
        dirPath: SECTIONS_DIR,
        files,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to read sections directory' });
    }
  });

  // Save per-section dedicated JSON storage files atomically to disk
  app.post(
    '/api/storage/sections',
    express.json({ limit: '50mb' }),
    (req, res) => {
      try {
        ensureDataDir();
        const files = Array.isArray(req.body?.files) ? req.body.files : [];
        let written = 0;
        for (const item of files) {
          const rawName = typeof item?.fileName === 'string' ? item.fileName.trim() : '';
          const content = typeof item?.content === 'string' ? item.content : '';
          if (
            !rawName ||
            !rawName.endsWith('.json') ||
            rawName.includes('/') ||
            rawName.includes('\\') ||
            rawName.includes('..')
          ) {
            continue;
          }
          const targetPath = path.join(SECTIONS_DIR, rawName);
          const tmpPath = path.join(SECTIONS_DIR, `${rawName}.tmp`);
          fs.writeFileSync(tmpPath, content, 'utf8');
          fs.renameSync(tmpPath, targetPath);
          written += 1;
        }
        res.json({
          ok: true,
          dirPath: SECTIONS_DIR,
          written,
        });
      } catch (err: any) {
        console.error('Sections disk persist error:', err);
        res.status(500).json({ error: err?.message || 'Failed to save section files' });
      }
    }
  );

  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(__dirname, 'dist', 'index.html'));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
    console.log(`Permanent SQLite file path: ${DB_FILE_PATH}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
