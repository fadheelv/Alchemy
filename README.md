# Alchemy – Kerry Predictive Maintenance Platform

**[Open the demo](https://alchemy-demo-alpha.vercel.app)**, no account needed. The data is made up and the predictions are simulated.

## Overview

Alchemy is a web based predictive maintenance platform developed for the AI Open Innovation Challenge 2026. The platform enables manufacturing companies to monitor machine health, analyze operational data, and support predictive maintenance through a centralized application.

The project was a **Finalist** and won the **AI Ethics Award** at the AI Open Innovation Challenge 2026. It is maintained as a portfolio project.

---

## Business Problem

Manufacturing companies often struggle with unexpected equipment failures due to limited visibility into machine conditions and maintenance data. Traditional maintenance approaches can lead to unnecessary servicing or unplanned downtime.

Alchemy addresses these challenges by providing a centralized platform for machine monitoring, maintenance management, and AI-powered predictive maintenance.

---

## Solution

The platform provides:

- Machine Monitoring Dashboard
- Predictive Maintenance Dashboard
- Machine Health Monitoring
- Maintenance Management
- Analytics Dashboard
- Anomaly Detection
- Notification Management
- User Authentication

---

## My Role

**Database Engineer**

### Responsibilities

- Designed and developed **12 relational database tables** to support AI powered predictive maintenance and machine health monitoring.
- Designed database schemas and optimized data structures for scalable and real time machine monitoring applications.
- Collaborated with frontend and backend developers to integrate database components with application workflows.
- Analyzed business requirements and translated them into scalable database solutions.
- Contributed to the AI Open Innovation Challenge 2026, where the project was a **Finalist** and won the **AI Ethics Award**.

---

## Technology Stack

|     Category    |           Technologies            |
|-----------------|-----------------------------------|
| Frontend        | React, TypeScript, Vite           |
| UI              | Tailwind CSS, shadcn/ui, Radix UI |
| Backend         | Supabase                          |
| Database        | PostgreSQL                        |
| Data Fetching   | React Query                       |
| Charts          | Recharts                          |
| Routing         | React Router                      |
| Version Control | Git, GitHub                       |

---

## AI Service

In the competition version, predictions came from a separate FastAPI service that used LSTM for Remaining Useful Life and XGBoost for anomaly severity. **That service and its trained models are not in this repository.** What is here is the side that talks to it:

- [`src/lib/ai-engine.ts`](src/lib/ai-engine.ts) sends sensor readings to `/predict` and `/dashboard-stats`, then stores the results in the database.
- [`src/demo/ai.ts`](src/demo/ai.ts) stands in for the service in the public demo. It uses simple rules, not the trained models.

---

## Database Responsibilities

- Relational Database Design
- Database Schema Design
- Entity Relationship Modeling
- Database Normalization
- Relationship Mapping
- Query Optimization
- Data Integrity
- Database Integration

---

## Key Features

- Machine Monitoring
- Machine Health Dashboard
- Predictive Maintenance
- Analytics
- Maintenance Management
- Notifications
- Authentication

---

## Project Structure

```text
src/
├── components/
├── pages/
├── hooks/
├── integrations/
├── lib/
├── services/
└── utils/

public/
```

---

## Installation

```bash
git clone https://github.com/fadheelv/Alchemy.git

cd Alchemy

npm install

# demo with made-up data, no account or keys needed
VITE_DEMO=1 npm run dev

# or with your own Supabase project
cp .env.example .env   # then fill in the values
npm run dev
```

Run the tests with `npm test`.

---

## Competition

**AI Open Innovation Challenge 2026**

**Achievement:** Finalist and winner of the AI Ethics Award

---

## License

This repository is maintained for portfolio and educational purposes.
