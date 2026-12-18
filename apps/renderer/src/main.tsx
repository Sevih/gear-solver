import React from "react";
import ReactDOM from "react-dom/client";
import "./theme.css";
import { App } from "./App.js";
import { resetOldResultRowsDefault } from "./lib/storage/resultRowsDefault.js";
import { dropRetiredKeys } from "./lib/storage/keys.js";

// Before the first read of the settings (O2, 16/12).
resetOldResultRowsDefault(localStorage);
dropRetiredKeys(localStorage);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
