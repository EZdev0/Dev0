# ☁️ Netlify Serverless & Edge Deployment (`netlify/README.md`) — EN / DE (v1.9.1)

🇬🇧 **English** | 🇩🇪 **Deutsch (unten)** · [⬅ Main README](../README.md) · [🌐 Master Concept](../docs/MASTER_CONCEPT.md)

---

## 🇬🇧 English Overview

This directory contains Netlify serverless function adapters (`@expo/server/adapter/netlify`) and routing rules (`netlify.toml`) enabling static Web exports (`expo export -p web`) alongside all server-side API routes (`/api/chat`, `/api/pool`, `/api/firebase-config`, `/api/owner-verify`, `/api/sandbox`, `/api/models`, `/api/search`, `/api/fetch`) and NVIDIA NIM edge redirects (`/api/nvidia/*`).

Configure `FIREBASE_CONFIG_JSON` (and optionally `OWNER_CLAIM_PASSPHRASE`) in Netlify Environment Variables so Google Sign-In and server-side Owner verification work cleanly without committing keys to Git.

---

## 🇩🇪 Deutsche Übersicht

Dieses Verzeichnis enthält die Netlify-Serverless-Adapter (`@expo/server/adapter/netlify`) und Routing-Konfigurationen (`netlify.toml`), mit denen der statische Web-Export (`expo export -p web`) samt aller Server-API-Routen (`/api/chat`, `/api/pool`, `/api/firebase-config`, `/api/owner-verify`, `/api/sandbox`, `/api/models`, `/api/search`, `/api/fetch`) und NVIDIA-NIM-Weiterleitungen betrieben wird.

Hinterlege `FIREBASE_CONFIG_JSON` (sowie optional `OWNER_CLAIM_PASSPHRASE`) in den Netlify-Umgebungsvariablen, damit Google Sign-In und die serverseitige Owner-Prüfung ohne Keys im Git-Repository zuverlässig funktionieren.
