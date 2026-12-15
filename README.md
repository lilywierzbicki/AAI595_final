# AAI595_final
Group 10's final project for Applied Machine Learning (AAI595).

**AI Heart Disease Risk Predictor**: a one-page questionnaire next to a beating 3D heart. Answer the questions, press **Check my heart**, and see your results from our risk models.

By Rakshita Singh, Sankalp Khira and Lilian Wierzbicki.

## Overview
Heart disease is the leading cause of death in the United States. According to the CDC, one person dies every 34 seconds from cardiovascular disease. For our project, our goal is to assist in eliminating the pattern of late diagnosis. We designed an app that allows users to accurately receive information on their risk of heart disease from anywhere, at any time. We hope that it will give users a better understanding of their help and what their next steps should be moving forward. The app may even be able to act as an assisting tool for medical professionals to track the overall health history of their patients.

The app takes information from users on their background, living habits, and symptoms. It uses the information to output a response stating whether they are at high or low risk of a heart condition. The AI has been trained using two datasets. The prediction model’s features are age, gender, symptom type, cholesterol level, fasting blood sugar, resting blood pressure, maximum heart rate, and lifestyle habits that increase risk. 

## What's in here

| Folder / file | What it is |
|---|---|
| `aai595_model.ipynb` | Our neural network (PyTorch), trained on `heart_disease_uci.csv` |
| `frontend/` | The website: questionnaire, 3D heart, results panel |
| `backend/` | The server that runs the models |
| `setup.sh` | One-time install |

## How to run it

You need [Node.js](https://nodejs.org) and [Python 3.10–3.13](https://www.python.org/downloads).

1. Install (first time only):
   ```bash
   bash setup.sh
   ```
2. Start the server (terminal 1):
   ```bash
   backend/.venv/bin/uvicorn app.main:app --app-dir backend --port 8010
   ```
3. Start the website (terminal 2):
   ```bash
   cd frontend && npm run dev
   ```
4. Open **http://localhost:5173**

In VS Code you can also use **Terminal → Run Task… → 2. Start the app**.

## Models

- **Our team's model:** the neural network from `aai595_model.ipynb` (test accuracy 81.88%, recall 92.21%)
- **AHA PREVENT:** validated 10-year heart risk equations (needs blood pressure, cholesterol and kidney results)
- **CDC NHANES model:** an experimental second check trained on national survey data

*For education and risk awareness. Not a medical diagnosis.*

More details: [docs/DETAILS.md](docs/DETAILS.md)
