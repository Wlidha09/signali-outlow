import 'dotenv/config';
import { defaultStore } from '../src/server/store.ts';

const result = defaultStore.resetTestData();
console.log(
  JSON.stringify(
    {
      ok: true,
      message: 'Données de test Signali purgées avec succès. Compteurs remis à zéro.',
      ...result,
    },
    null,
    2
  )
);
