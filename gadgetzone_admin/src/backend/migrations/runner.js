import '../config/env.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sequelize from '../config/database.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runMigrations() {
  await sequelize.authenticate();
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name VARCHAR(255) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const [appliedRows] = await sequelize.query('SELECT name FROM schema_migrations');
  const applied = new Set(appliedRows.map((r) => r.name));

  const files = fs
    .readdirSync(__dirname)
    .filter((f) => /^\d+_.*\.js$/.test(f))
    .sort();

  let count = 0;
  for (const file of files) {
    const mod = await import(pathToFileURL(path.join(__dirname, file)).href);
    const migrationName = mod.name || file.replace(/\.js$/, '');
    if (applied.has(migrationName)) {
      console.log(`⏭️  Already applied: ${migrationName}`);
      continue;
    }
    console.log(`▶️  Applying migration: ${migrationName}`);
    await mod.up(sequelize);
    await sequelize.query('INSERT INTO schema_migrations (name) VALUES (:name) ON CONFLICT (name) DO NOTHING', {
      replacements: { name: migrationName }
    });
    count++;
    console.log(`✅ Applied: ${migrationName}`);
  }

  console.log(`🎉 Migrations complete (${count} new applied).`);
  await sequelize.close();
}

runMigrations().catch((err) => {
  console.error('❌ Migration failed:', err);
  process.exit(1);
});
