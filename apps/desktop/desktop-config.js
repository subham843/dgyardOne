const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

/**
 * Manages configurable Desktop Vault root, Multi-Company isolated folders & Backups folder.
 */
class DesktopDataConfig {
  constructor(userDataDir, documentsDir) {
    this.userDataDir = userDataDir;
    this.configPath = path.join(userDataDir, 'dgyard-desktop-config.json');
    const baseDocs = documentsDir || userDataDir;
    const preferredDir = path.join(baseDocs, 'D.G.Yard One Data');
    const legacyDir = path.join(baseDocs, 'CosmoTrack ERP Data');
    this.defaultDataDir =
      !fs.existsSync(preferredDir) && fs.existsSync(legacyDir) ? legacyDir : preferredDir;
    this.config = this.load();
    this.ensureDirStructure(this.getActiveDataDir());
    this.migrateLegacyFilesIfNeeded();
  }

  normalizeCompanies(rawConfig, rootDir) {
    const companies = Array.isArray(rawConfig?.companies)
      ? rawConfig.companies.filter((c) => c && typeof c.id === 'string' && typeof c.folderPath === 'string')
      : [];

    if (companies.length === 0) {
      companies.push({
        id: 'default',
        name: 'Default Company Vault',
        gstin: null,
        city: null,
        industryType: 'GENERAL_TRADING',
        mode: 'PRIMARY',
        folderPath: rootDir,
        createdAt: new Date().toISOString(),
        isDefault: true,
      });
    }

    const activeCompanyId =
      typeof rawConfig?.activeCompanyId === 'string' &&
      companies.some((c) => c.id === rawConfig.activeCompanyId)
        ? rawConfig.activeCompanyId
        : companies[0].id;

    return { companies, activeCompanyId };
  }

  load() {
    try {
      if (fs.existsSync(this.configPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
        if (parsed && typeof parsed.dataDir === 'string' && parsed.dataDir.trim()) {
          const rootDir = parsed.dataDir.trim();
          const { companies, activeCompanyId } = this.normalizeCompanies(parsed, rootDir);
          return {
            dataDir: rootDir,
            companies,
            activeCompanyId,
          };
        }
      }
    } catch {
      // fall through to default
    }
    const { companies, activeCompanyId } = this.normalizeCompanies(null, this.defaultDataDir);
    return {
      dataDir: this.defaultDataDir,
      companies,
      activeCompanyId,
    };
  }

  persist() {
    if (!fs.existsSync(this.userDataDir)) {
      fs.mkdirSync(this.userDataDir, { recursive: true });
    }
    fs.writeFileSync(this.configPath, JSON.stringify(this.config, null, 2), 'utf8');
  }

  getActiveCompany() {
    return (
      this.config.companies.find((c) => c.id === this.config.activeCompanyId) ||
      this.config.companies[0]
    );
  }

  getActiveDataDir() {
    const active = this.getActiveCompany();
    return active?.folderPath || this.config.dataDir;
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
    const activeDir = this.getActiveDataDir();
    const names = ['dgyard-local-db.json', 'dgyard-license.json'];
    for (const fileName of names) {
      const legacyPath = path.join(this.userDataDir, fileName);
      const targetPath = path.join(activeDir, fileName);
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
    const activeDir = this.getActiveDataDir();
    const active = this.getActiveCompany();
    return {
      dataDir: activeDir,
      rootDataDir: this.config.dataDir,
      backupsDir: path.join(activeDir, 'Backups'),
      dbFilePath: path.join(activeDir, 'dgyard-local-db.json'),
      licenseFilePath: path.join(activeDir, 'dgyard-license.json'),
      activeCompanyId: active?.id || 'default',
      activeCompanyName: active?.name || 'Default Company Vault',
    };
  }

  getCompanyState() {
    return {
      rootDataDir: this.config.dataDir,
      activeCompanyId: this.config.activeCompanyId,
      companies: this.config.companies,
    };
  }

  createCompany({ name, gstin, city, industryType, mode }) {
    const cleanName = String(name || '').trim();
    if (cleanName.length < 2) {
      throw new Error('Company name must be at least 2 characters.');
    }
    const slug = cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 20) || 'company';
    const id = `co-${slug}-${crypto.randomBytes(2).toString('hex')}`;
    const folderPath = path.join(this.config.dataDir, 'Companies', id);
    this.ensureDirStructure(folderPath);

    const company = {
      id,
      name: cleanName,
      gstin: gstin ? String(gstin).trim().toUpperCase() : null,
      city: city ? String(city).trim() : null,
      industryType: industryType || 'GENERAL_TRADING',
      mode: mode || 'OFFLINE_LOCAL',
      folderPath,
      createdAt: new Date().toISOString(),
      isDefault: false,
    };

    this.config.companies.push(company);
    this.config.activeCompanyId = company.id;
    this.persist();
    return {
      company,
      paths: this.getPaths(),
      ...this.getCompanyState(),
    };
  }

  switchCompany(companyId) {
    const target = this.config.companies.find((c) => c.id === companyId);
    if (!target) {
      throw new Error('Selected company vault was not found.');
    }
    this.ensureDirStructure(target.folderPath);
    this.config.activeCompanyId = target.id;
    this.persist();
    return {
      company: target,
      paths: this.getPaths(),
      ...this.getCompanyState(),
    };
  }

  changeDataDir(nextDir, copyExistingData = true) {
    const cleanNext = path.resolve(String(nextDir || '').trim());
    if (!cleanNext) throw new Error('Target data directory path cannot be empty.');
    const active = this.getActiveCompany();
    const prevDir = this.getActiveDataDir();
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

    if (active) {
      active.folderPath = cleanNext;
      if (active.id === 'default') {
        this.config.dataDir = cleanNext;
      }
    } else {
      this.config.dataDir = cleanNext;
    }
    this.persist();
    return this.getPaths();
  }
}

module.exports = { DesktopDataConfig };
