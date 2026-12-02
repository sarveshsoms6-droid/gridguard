import { createContext, useContext } from 'react';

export const ThemeContext = createContext({
  theme: 'dark',
  isDark: true,
  setTheme: () => {},
  toggleTheme: () => {},
});

/** Read the active GRIDGUARD UI theme ('dark' or 'light') and toggle helpers. */
export function useTheme() {
  return useContext(ThemeContext);
}
