import { ref } from 'vue';

const DARK_MODE_KEY = 'darkMode';

export const isDarkMode = ref(localStorage.getItem(DARK_MODE_KEY) === 'true');

export const toggleDarkMode = () => {
  isDarkMode.value = !isDarkMode.value;
  localStorage.setItem(DARK_MODE_KEY, String(isDarkMode.value));
  applyTheme();
};

export const applyTheme = () => {
  // Beide Klassen setzen: 'dark' für eigene Regeln in variables.css, 'ion-palette-dark' für Ionic 8 Dark-Palette
  document.documentElement.classList.toggle('dark', isDarkMode.value);
  document.documentElement.classList.toggle('ion-palette-dark', isDarkMode.value);
};

// Initial apply
applyTheme();
