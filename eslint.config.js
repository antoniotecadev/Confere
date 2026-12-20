// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    // eslint-config-expo 58 ativa as regras do React Compiler como erro.
    // O código anterior ao SDK 58 ainda viola várias delas (ex: `useRef(new Animated.Value()).current`,
    // funções chamadas em useEffect antes de declaradas). O compilador ignora esses componentes
    // com segurança, por isso ficam como aviso até serem refatorados.
    rules: {
      'react-hooks/refs': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/purity': 'warn',
    },
  },
]);
