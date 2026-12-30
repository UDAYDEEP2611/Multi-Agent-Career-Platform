
import "./demo/install";
import React from "react";
import axios from "axios";
import { installUdovraLimitPrompt } from "./pages/Billing/upgradePrompt";
import ReactDOM from "react-dom/client";
import "bootstrap/dist/css/bootstrap.min.css";
import "bootstrap-icons/font/bootstrap-icons.css";
import "bootstrap/dist/js/bootstrap.bundle.min.js";
import "./index.css";
import App from "./App.jsx";

installUdovraLimitPrompt(axios);

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
