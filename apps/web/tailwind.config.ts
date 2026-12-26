/** @type {import('tailwindcss').Config} */
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#fff4ed",
          100: "#ffe6d5",
          500: "#f95d22",
          600: "#e04810",
          700: "#b8360b",
        },
        ink: {
          900: "#171412",
          700: "#3f3834",
          500: "#6f6660",
        },
      },
    },
  },
  plugins: [],
};
