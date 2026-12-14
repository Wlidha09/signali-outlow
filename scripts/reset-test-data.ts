import fs from 'node:fs';
import path from 'node:path';

const legacyPaths = [
  path.resolve(process.cwd(), 'data'),
  path.resolve(process.cwd(), 'uploads'),
];

const removedPaths: string[] = [];
for (const target of legacyPaths) {
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
    removedPaths.push(path.relative(process.cwd(), target));
  }
}

console.log(
  JSON.stringify(
    {
      ok: true,
      removedLegacyDiskDirs: removedPaths,
      message:
        'Stockage disque local nettoyé. Pour purger les collections Cloud Firestore (users, reports, comments, withdrawals, verrous) et les fichiers Firebase Storage (cin_documents/, reports/), utilisez le bouton "Purger Firestore & Storage" dans l’Espace Autorités (Web ou Flutter).',
    },
    null,
    2
  )
);
