import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const storageRulesPath = path.resolve(process.cwd(), 'storage.rules');

test('firebase-blueprint.json covers all Signali Firestore collections and required properties', () => {
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
    entities: Record<string, { required?: string[]; properties: Record<string, unknown> }>;
    firestore: Record<string, { schema: { $ref: string } }>;
  };

  const expectedPaths = [
    'users/{uid}',
    'cin_locks/{cin}',
    'phone_locks/{phoneHash}',
    'reports/{reportId}',
    'reports/{reportId}/comments/{commentId}',
    'withdrawals/{withdrawalId}',
    'admins/{uid}',
  ];

  for (const p of expectedPaths) {
    assert.ok(blueprint.firestore[p], `Missing collection path in blueprint: ${p}`);
  }

  const userProps = blueprint.entities.User.properties;
  for (const field of [
    'uid',
    'cin',
    'phone',
    'firstName',
    'lastName',
    'address',
    'verified',
    'cinRectoPath',
    'cinVersoPath',
    'cinRectoUrl',
    'cinVersoUrl',
  ]) {
    assert.ok(userProps[field], `Missing User property: ${field}`);
  }

  const reportProps = blueprint.entities.Report.properties;
  for (const field of ['evidenceStoragePath', 'evidenceImage', 'evidenceMediaType', 'status']) {
    assert.ok(reportProps[field], `Missing Report property: ${field}`);
  }
});

test('firestore.rules enforces Eight Pillars & blocks Dirty Dozen invariants', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');

  // Pillar 1 / 4.1: Global default deny
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  // Pillar 2: Validation helpers present
  for (const helper of ['isValidUser', 'isValidReport', 'isValidComment', 'isValidWithdrawal']) {
    assert.ok(rules.includes(`function ${helper}(`), `Missing helper: ${helper}`);
  }
  // Pillar 3: Path ID hardening
  assert.ok(rules.includes('isValidId(uid)'));
  assert.ok(rules.includes('isValidId(reportId)'));
  // Pillar 6 & 8: No blanket list/read on users
  assert.ok(!rules.includes('allow read: if isSignedIn();'));
  assert.ok(!rules.includes('allow list: if isSignedIn();'));
  // Pillar 7: Atomic balance debit check on withdrawals
  assert.ok(rules.includes('getAfter(/databases/$(database)/documents/users/$(request.auth.uid))'));
  // Pillar 13: Server timestamps enforced
  assert.ok(rules.includes('incoming().createdAt == request.time'));
  assert.ok(rules.includes('incoming().updatedAt == request.time'));
  // Admin check includes verified email check
  assert.ok(rules.includes("request.auth.token.email == 'wlidha09@gmail.com'"));
  assert.ok(rules.includes('request.auth.token.email_verified == true'));
});

test('storage.rules isolates cin_documents/{uid}/ and constrains reports/{reportId}/', () => {
  const storageRules = fs.readFileSync(storageRulesPath, 'utf8');
  assert.ok(storageRules.includes('match /cin_documents/{uid}/{fileName}'));
  assert.ok(storageRules.includes("fileName in ['recto.jpg', 'verso.jpg']"));
  assert.ok(storageRules.includes('match /reports/{reportId}/{fileName}'));
  assert.ok(storageRules.includes("request.resource.contentType.matches('image/.*')"));
  assert.ok(storageRules.includes("request.resource.contentType.matches('video/.*')"));
});
