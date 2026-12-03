# MarginGuard — Price-Shock & Restock Resilience Simulator

Built for **UREEKA General Member Recruitment Case Study** under the theme **"Building Resilience in an Uncertain World"** (*Subtheme: Inclusive Economic Transformation*).

## Problem Statement
Micro-retailers and small shops often manage pricing and restocking using rough intuition. When supplier costs spike suddenly or purchasing power drops, delayed price adjustments erode profit margins and poor restock prioritization locks up limited cashflow.

## Key Features
- **Real-Time Price-Shock & Demand Simulator:** Interactive stress testing for supplier cost hikes (-30% to +60%) and demand shifts (-50% to +50%).
- **Deterministic Risk Classification:** Automatically flags items into `CRITICAL_MARGIN`, `LOW_RUNWAY`, or `HEALTHY`.
- **1-Click Price Adjustment:** Calculates recommended selling prices to preserve target margins and lets owners apply them immediately.
- **Smart Restock Budget Allocation:** Prioritizes limited restock capital based on sales velocity, stock urgency, and margin viability.

## Tech Stack
- **Frontend:** Next.js (App Router), React, TypeScript, Tailwind CSS
- **Backend API:** Next.js Route Handlers (`/api/simulate`, `/api/presets`) with a pure TypeScript deterministic simulation engine (`src/lib/simulationEngine.ts`)
- **Deployment:** Vercel

## Local Setup
```bash
npm install
npm run dev
