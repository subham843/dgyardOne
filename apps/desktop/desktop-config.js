const fs = require('fs');
const path = require('path');

/**
 * Manages Tally-style configurable Company Data Directory & Backups folder.
 */
class DesktopDataConfig {
  constructor(userDataDir, documentsDir) {
    this.userDataDir = userDataDir;
    this.configPath = path.join(userDataDir, 'dgyard-desktop-config.json');
    this.defaultDataDir = path.join(documentsDir || userDataDir, 'CosmoTrack ERP Data');
    this.config = this.load();
    this.ensureDirStructure(this.config.dataDir);
    this.migrateLegacyFilesIfNeeded();
  }

  load() {
    try {
      if (fs.existsSync(this.configPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
        if (parsed && typeof parsed.dataDir === 'string' && parsed.dataDir.trim()) {
          return { dataDir: parsed.dataDir.trim() };
        }
      }
    } catch {
      // fall through to default
    }
    return { dataDir: this.defaultDataDir };
  }

  persist() {
    if (!fs.existsSync(this.userDataDir)) {
      fs.mkdirSync(this.userDataDir, { recursive: true });
    }
    fs.writeFileSync(this.configPath, JSON.stringify(this.config, null, 2), 'utf8');
  }

  ensureDirStructure(targetDir) {
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    const backupsDir = path.join(targetDir, 'Backups');
    if (!fs.existsSync(backupsDir)) {
      fs.mkdirSync(backupsDir, { recursive: true });
    }
    return { dataDir: targetDir, backupsDir };
  }

  migrateLegacyFilesIfNeeded() {
    const names = ['dgyard-local-db.json', 'dgyard-license.json'];
    for (const fileName of names) {
      const legacyPath = path.join(this.userDataDir, fileName);
      const targetPath = path.join(this.config.dataDir, fileName);
      if (legacyPath !== targetPath && fs.existsSync(legacyPath) && !fs.existsSync(targetPath)) {
        try {
          fs.copyFileSync(legacyPath, targetPath);
        } catch {
          // non-fatal copy error
        }
      }
    }
  }

  getPaths() {
    return {
      dataDir: this.config.dataDir,
      backupsDir: path.join(this.config.dataDir, 'Backups'),
      dbFilePath: path.join(this.config.dataDir, 'dgyard-local-db.json'),
      licenseFilePath: path.join(this.config.dataDir, 'dgyard-license.json'),
    };
  }

  changeDataDir(nextDir, copyExistingData = true) {
    const cleanNext = path.resolve(String(nextDir || '').trim());
    if (!cleanNext) throw new Error('Target data directory path cannot be empty.');
    const prevDir = this.config.dataDir;
    this.ensureDirStructure(cleanNext);

    if (copyExistingData && prevDir !== cleanNext) {
      for (const fileName of ['dgyard-local-db.json', 'dgyard-license.json']) {
        const src = path.join(prevDir, fileName);
        const dest = path.join(cleanNext, fileName);
        if (fs.existsSync(src) && !fs.existsSync(dest)) {
          fs.copyFileSync(src, dest);
        }
      }
    }

    this.config.dataDir = cleanNext;
    this.persist();
    return this.getPaths();
  }
}

module.exports = { DesktopDataConfig };
