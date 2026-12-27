/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: {
          950: "#061224",
          900: "#0B1F3A",
          800: "#122C52",
          700: "#1E3A8A",
        },
      },
    },
  },
  plugins: [],
};
