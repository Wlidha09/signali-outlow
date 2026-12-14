import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'mobile_flutter/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
