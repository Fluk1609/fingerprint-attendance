import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App.jsx";
import AdminAuthProvider from "./auth/AdminAuthProvider.jsx";

import "./styles/legacy.css";
import "./index.css";
import "./styles/admin-auth.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <AdminAuthProvider>
      <App />
    </AdminAuthProvider>
  </StrictMode>
);