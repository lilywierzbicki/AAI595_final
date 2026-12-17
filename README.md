# AAI595_final
Group 10's final project for Applied Machine Learning (AAI595).

# AI Heart Disease Risk Predictor

A website that asks you some simple questions about your health and shows how they relate to heart disease, next to a beating 3D heart you can look inside.

**Team:** Rakshita Singh (medical research), Lilian Wierzbicki (machine learning model), Sankalp Khira (website)

## Overview
Heart disease is the leading cause of death in the United States. According to the CDC, one person dies every 34 seconds from cardiovascular disease. For our project, our goal is to assist in eliminating the pattern of late diagnosis. We designed an app that allows users to accurately receive information on their risk of heart disease from anywhere, at any time. We hope that it will give users a better understanding of their help and what their next steps should be moving forward. The app may even be able to act as an assisting tool for medical professionals to track the overall health history of their patients.

The app takes information from users on their background, living habits, and symptoms. It uses the information to output a response stating whether they are at high or low risk of a heart condition. The AI has been trained using two datasets. The prediction model’s features are age, gender, symptom type, cholesterol level, fasting blood sugar, resting blood pressure, maximum heart rate, and lifestyle habits that increase risk.

> ⚠️ **This is a school project for learning. It is not a medical diagnosis.** If you have chest pain or feel very unwell, call your local emergency number (911 in the US).

<img src="docs/images/1-home.jpg" alt="The home screen: questions on the left, a 3D heart on the right" width="720">

---

## Contents

1. [What does it do?](#1-what-does-it-do)
2. [How to use it](#2-how-to-use-it)
3. [The questions](#3-the-questions)
4. [Your results, explained](#4-your-results-explained)
5. [The models behind it](#5-the-models-behind-it)
6. [The data and how we cleaned it](#6-the-data-and-how-we-cleaned-it)
7. [How to run it on your computer](#7-how-to-run-it-on-your-computer)
8. [Try this example](#8-try-this-example)
9. [If something goes wrong](#9-if-something-goes-wrong)
10. [What's in each folder](#10-whats-in-each-folder)
11. [Sources and credits](#11-sources-and-credits)

---

## 1. What does it do?

Heart disease is the number one cause of death in the US, and it is often found late. This website helps people notice their risk early.

- You answer a few questions on **one page**.
- You press **Check my heart**.
- The website runs our **machine learning model** (and two other models) on your answers.
- It shows your results next to a **3D heart** that beats in real time.
- It points to the parts of the heart your answers are linked to.

Nothing you type is saved. Your answers are only used to work out your results.

---

## 2. How to use it

**Step 1: Answer the questions.** They are on the left side. Skip any you don't know.

**Step 2: Press "Check my heart".** The button is at the bottom of the questions.

**Step 3: Look inside the heart.** The heart moves to the middle and becomes see-through. You can see the four chambers, labels, and blood moving through it.
- Blue dots = blood with **little oxygen** (coming back from the body)
- Red dots = blood with **lots of oxygen** (going out to the body)
- Drag to turn the heart. Scroll to zoom in. Press **Esc** or **Close** to go back.

You can also just move your mouse over the heart at any time to open this view.

<img src="docs/images/2-inside-heart.jpg" alt="The see-through heart with chambers, labels and blood flow" width="720">

**Step 4: Read your results** in the panel on the right (see [section 4](#4-your-results-explained)).

**Step 5: Click an area** under "Areas linked to your answers" to zoom in on that part of the heart and read about it.

<img src="docs/images/6-area-close-up.jpg" alt="Close-up of the left ventricle with an explanation panel" width="720">

### Safety first

If you tick an emergency symptom (like chest pain **right now**), the website stops and tells you to call emergency services straight away. It does this before showing any scores.

<img src="docs/images/7-emergency.jpg" alt="The emergency warning screen" width="720">

### Works on phones too

On a phone, the heart sits at the top and the questions scroll underneath.

<img src="docs/images/8-phone.jpg" alt="The website on a phone" width="260">

---

## 3. The questions

All questions are optional. The more you answer, the better the results.

| # | Question | Why we ask |
|---|---|---|
| 1 | How are you feeling right now? | To catch emergencies first |
| 2 | Age | Risk goes up with age |
| 3 | Sex at birth | Risk is different for men and women |
| 4 | Height and weight | Used to work out BMI |
| 5 | Do you smoke? | Smoking damages blood vessels |
| 6 | Has a doctor told you that you have diabetes, high blood pressure or heart disease? | These are big risk factors |
| 7 | Did a parent or sibling have heart trouble young? | Heart disease runs in families |
| 8 | How active are you? | Exercise protects the heart |
| 9 | If you get chest pain, what is it like? | Used by our model |
| 10 | Your numbers (blood pressure, cholesterol, kidney test, heart rate, blood sugar) | From a check-up. Needed for the 10-year estimate |
| 11 | Heart test results (ECG, treadmill test, calcium scan) | Only if you have had these tests |

---

## 4. Your results, explained

The results panel has a few parts. Here is what each one means.

<img src="docs/images/3-results.jpg" alt="Results panel showing a 42.3% 10-year risk" width="720">

### The 10-year risk estimate (top)
This comes from the **American Heart Association's PREVENT equations**, which doctors use.
- Example: **42.3%** means that out of 100 people with numbers like yours, about 42 would be expected to have a heart attack, stroke or heart failure in the next 10 years.
- It only appears if you fill in **all of question 10** (and are aged 30–79 without a heart disease diagnosis). If something is missing, it says "Insufficient information" instead of guessing.

### Our team's model
This is **our own neural network** (see [section 5](#5-the-models-behind-it)).
- It gives a score, like **86%**. This shows how closely your answers match patients in our data whose heart arteries were narrowed.
- It also shows **which answers pushed the score up or down**, and by how much.
- It is **not** your chance of having heart disease. It is an experimental school model.

<img src="docs/images/4-team-model.jpg" alt="Our team's model showing an 86% score and its top factors" width="720">

### Calcium in the heart's arteries
If you have had a **CT calcium scan**, you can enter your score in question 11.
- The score is put into a band: 0 none, 1–9 minimal, 10–99 mild, 100–299 moderate, 300–999 severe, 1000+ extreme.
- The heart then shows **small ivory spots** on its arteries. More calcium = more spots.
- If you have not had a scan, no calcium is drawn. Only a scan can measure it.

<img src="docs/images/5-calcium.jpg" alt="Calcium score of 850 with deposits drawn on the heart" width="720">

### Areas linked to your answers
This list connects your answers to parts of the heart. For example:
- High blood pressure → **left ventricle** and **aorta**
- Smoking → **coronary arteries** (the heart's own blood supply)

These are areas your answers **can affect over time**. The website does not claim to find a problem there.

### Heart rate
The heart and the ECG line beat at:
- your **resting heart rate**, if you entered one, or
- a faster example rate, if you said your heart races, or
- **68 bpm** (a normal example) otherwise.

---

## 5. The models behind it

### Our team's model (the main one)
A small **neural network** built in PyTorch. The code is in [`aai595_model.ipynb`](aai595_model.ipynb).

| | |
|---|---|
| Data | UCI Heart Disease, 920 patients |
| Inputs | Age, sex, chest pain type, blood pressure, cholesterol, fasting blood sugar, resting ECG, highest heart rate, chest pain during exercise |
| Layers | 1 hidden layer with 6 neurons, ReLU |
| Training | 1000 epochs, batch size 200, Adam optimizer, L2 regularization |
| Split | 70% training, 15% validation, 15% testing |

**Results on the test data (patients the model never saw):**

| Accuracy | Precision | Recall | ROC-AUC |
|---|---|---|---|
| **81.88%** | 78.89% | **92.21%** | 0.886 |

We cared most about **recall**: the model found 71 of the 77 people who had heart disease. Missing someone who is sick is worse than sending a healthy person for a check-up.

### AHA PREVENT equations
Official equations from the American Heart Association (2023). They estimate your **10-year risk** of a heart attack, stroke or heart failure. We checked our version against published example results.

### CDC NHANES model (experimental)
A second, simple model trained on a big US health survey. It uses easy questions (age, smoking, diabetes, activity and so on). It tells you how common heart disease is among people with answers like yours. We use it only as an extra check.

---

## 6. The data and how we cleaned it

### UCI Heart Disease data
The data comes as **four separate files from four hospitals** (Cleveland, Hungary, Switzerland, Long Beach). To use it, we:

1. **Joined** the four files into one table of 920 patients.
2. **Fixed missing values.** Missing answers were written as `?`, so we marked them as empty.
3. **Made codes readable.** For example, chest pain types 1–4 became words like "typical angina".
4. **Removed columns** most people would not know without special heart tests.
5. **Made the answer simple:** heart disease **yes** or **no**.
6. **Filled in blanks** using the training data only (middle value or most common answer), so the test patients stayed unseen.

<img src="docs/images/9-data-cleaning-code.png" alt="Python code that cleans the UCI data" width="720">

After cleaning, we retrained the model and got **exactly the same results** as our notebook.

### CDC NHANES data
A national US health survey. Each person's answers are spread over several files, so we joined them using each person's ID. We kept adults aged 30–79 with complete answers: **6,531 people** to train, and **4,922 people** from a later survey to test (ROC-AUC about 0.81).

---

## 7. How to run it on your computer

### What you need (one time)
- [VS Code](https://code.visualstudio.com) (optional, but easiest)
- [Node.js](https://nodejs.org) version 20 or newer
- [Python](https://www.python.org/downloads) version 3.10 to 3.13

### Step 1: Download the project
Click the green **Code** button on GitHub → **Download ZIP**, then unzip it. Or use Git:

```bash
git clone https://github.com/lilywierzbicki/AAI595_final.git
```

### Step 2: Install (first time only, about 2–3 minutes)
Open a terminal in the project folder and run:

```bash
bash setup.sh
```

This sets up Python for the server and downloads the website's libraries.

### Step 3: Start the app
The app has **two parts**, and both must be running.

**Easy way (VS Code):** open the folder, then go to **Terminal → Run Task… → 2. Start the app**.

**By hand:** open **two** terminals in the project folder.

Terminal 1, the server:
```bash
backend/.venv/bin/uvicorn app.main:app --app-dir backend --port 8010
```

Terminal 2, the website:
```bash
cd frontend && npm run dev
```

### Step 4: Open it
Go to **http://localhost:5173** in your browser.

### Step 5: Stop it
Click into each terminal and press **Ctrl + C**.

---

## 8. Try this example

Want to see every part of the results? Enter this "high-risk" example patient:

| Question | Answer |
|---|---|
| 1 | tick only **chest discomfort when I'm active (not right now)** |
| 2–3 | **75**, **male** |
| 4 | **175 cm**, **98 kg** |
| 5 | **yes** (smokes) |
| 6 | diabetes **yes**, high blood pressure **yes**, heart disease **no** |
| 7 | **yes** |
| 8 | **mostly inactive** |
| 9 | **pressure or tightness when I'm active that goes away when I rest** |
| 10 | BP **172**, BP pills **yes**, cholesterol **280**, HDL **34**, statin **no**, eGFR **52**, resting heart rate **92**, blood sugar **160** |
| 11 | ECG **LVH**, treadmill heart rate **105**, calcium score **850** |

**You should see:** 42.3% 10-year risk, our model at 86%, severe calcium (850), and the heart beating at 92 bpm.

---

## 9. If something goes wrong

| You see | What to do |
|---|---|
| "Analysis service offline" | The server is not running. Start it (Step 3, terminal 1). |
| "Insufficient information" | Fill in all of question 10 to get the 10-year estimate. |
| "Port already in use" | The app is already running somewhere. Close the other terminal first. |
| `No matching distribution found for fastapi` | Your Python is too old. Use `bash setup.sh` or install Python 3.13. |
| `command not found: npm` | Install Node.js, then restart your terminal. |
| The page won't load at `127.0.0.1:5173` | Use **http://localhost:5173** instead. |

---

## 10. What's in each folder

| Folder / file | What's inside |
|---|---|
| `aai595_model.ipynb` | Our neural network notebook (training and testing) |
| `heart_disease_uci.csv` | The UCI heart disease data used by the notebook |
| `frontend/` | The website: questions, 3D heart, ECG, results panel |
| `backend/` | The server that runs the models |
| `backend/ml/` | Code that cleans the data and trains the models |
| `assets/` | Pictures and textures for the heart |
| `shared/` | Facts about each part of the heart (with sources) |
| `docs/` | Screenshots and [extra details](docs/DETAILS.md) |
| `presentation/` | Images for our slides |
| `setup.sh` | The one-time install script |

---

## 11. Sources and credits

- **UCI Heart Disease data:** Janosi, Steinbrunn, Pfisterer and Detrano (1988), [UCI Machine Learning Repository](https://archive.ics.uci.edu/dataset/45/heart+disease), CC BY 4.0
- **NHANES data:** [CDC National Center for Health Statistics](https://www.cdc.gov/nchs/nhanes/), public domain
- **PREVENT equations:** Khan et al., *Circulation* 2024, [doi:10.1161/CIRCULATIONAHA.123.067626](https://doi.org/10.1161/CIRCULATIONAHA.123.067626)
- **Calcium score bands:** [MedlinePlus: Heart CT scan](https://medlineplus.gov/ency/article/007344.htm)
- **Heart facts:** NHLBI, CDC, American Heart Association and MedlinePlus (links in `shared/anatomy.json`)
- **Heart images:** generated with Higgsfield; the 3D heart itself is built in code with Three.js

*For education and risk awareness. Not a medical diagnosis.*
