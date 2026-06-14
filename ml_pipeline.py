import os
import re
import string
import time
import json
import numpy as np
import pandas as pd
import joblib
from sklearn.model_selection import train_test_split
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.naive_bayes import MultinomialNB
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix
import nltk
from nltk.corpus import stopwords
from nltk.stem import WordNetLemmatizer
from nltk.tokenize import word_tokenize

# Ensure NLTK data is downloaded
try:
    nltk.data.find('corpora/stopwords')
    nltk.data.find('corpora/wordnet')
    nltk.data.find('tokenizers/punkt')
except LookupError:
    nltk.download('stopwords')
    nltk.download('wordnet')
    nltk.download('omw-1.4')
    nltk.download('punkt')

# Preprocessing utilities
lemmatizer = WordNetLemmatizer()
try:
    stop_words = set(stopwords.words('english'))
except Exception:
    stop_words = set()
punctuation_set = set(string.punctuation)

def clean_text(text):
    if not isinstance(text, str):
        return ""
    # Remove template tags in text like {product_purchased}
    text = re.sub(r'\{[a-zA-Z0-9_]+\}', '', text)
    # Convert to lowercase
    text = text.lower()
    # Remove numbers and punctuation, keeping only letters and spaces
    text = re.sub(r'[^a-z\s]', '', text)
    
    # Tokenization with fallback
    try:
        tokens = word_tokenize(text)
    except Exception:
        tokens = text.split()
        
    # Remove stopwords and punctuation, and lemmatize
    cleaned = []
    for token in tokens:
        if token not in stop_words and token not in punctuation_set and len(token) > 1:
            cleaned.append(lemmatizer.lemmatize(token))
            
    return " ".join(cleaned)

def load_data(csv_path='customer_support_tickets.csv'):
    df = pd.read_csv(csv_path)
    # Fill missing values
    df['Ticket Subject'] = df['Ticket Subject'].fillna('')
    df['Ticket Description'] = df['Ticket Description'].fillna('')
    # Combined feature
    df['combined_text'] = df['Ticket Subject'] + " " + df['Ticket Description']
    return df

def train_and_evaluate(X_train_vec, X_test_vec, y_train, y_test):
    # Logistic Regression
    lr = LogisticRegression(C=1.0, max_iter=1000, random_state=42)
    # Multinomial Naive Bayes
    nb = MultinomialNB(alpha=0.1)
    # Random Forest
    rf = RandomForestClassifier(n_estimators=50, max_depth=15, random_state=42, n_jobs=-1)
    
    models = {'Logistic Regression': lr, 'Multinomial Naive Bayes': nb, 'Random Forest': rf}
    results = {}
    
    for name, model in models.items():
        t0 = time.time()
        model.fit(X_train_vec, y_train)
        train_time = time.time() - t0
        
        preds = model.predict(X_test_vec)
        acc = accuracy_score(y_test, preds)
        
        results[name] = {
            'model': model,
            'accuracy': acc,
            'train_time': train_time,
            'preds': preds
        }
    return results

def run_pipeline(csv_path='customer_support_tickets.csv', models_dir='models'):
    os.makedirs(models_dir, exist_ok=True)
    print("Loading data...")
    df = load_data(csv_path)
    
    print("Cleaning text (this may take a minute for 8.4k rows)...")
    t0 = time.time()
    df['cleaned_text'] = df['combined_text'].apply(clean_text)
    print(f"Cleaned in {time.time() - t0:.2f}s")
    
    # We will train two classifiers: Category (Ticket Type) and Priority (Ticket Priority)
    targets = {
        'category': 'Ticket Type',
        'priority': 'Ticket Priority'
    }
    
    pipeline_metrics = {}
    
    for key, col in targets.items():
        print(f"\n--- Training Models for Target: {col} ---")
        X = df['cleaned_text']
        y = df[col].astype(str)
        
        X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42, stratify=y)
        
        # Fit vectorizer specifically for this target or a global one
        # Let's fit a specific vectorizer to maximize class signal
        vectorizer = TfidfVectorizer(max_features=2000, ngram_range=(1, 2), sublinear_tf=True)
        X_train_vec = vectorizer.fit_transform(X_train)
        X_test_vec = vectorizer.transform(X_test)
        
        results = train_and_evaluate(X_train_vec, X_test_vec, y_train, y_test)
        
        # Automatically choose the best model
        best_name = max(results, key=lambda k: results[k]['accuracy'])
        best_model_info = results[best_name]
        best_model = best_model_info['model']
        best_accuracy = best_model_info['accuracy']
        
        print(f"Chosen best model for {key}: {best_name} (Accuracy: {best_accuracy:.4f})")
        
        # Re-predict on test set to compute detailed reports
        y_pred = best_model_info['preds']
        classes = sorted(list(y.unique()))
        
        # Confusion matrix
        cm = confusion_matrix(y_test, y_pred, labels=classes)
        
        # Classification report
        rep = classification_report(y_test, y_pred, labels=classes, output_dict=True)
        
        # Save models
        joblib.dump(best_model, os.path.join(models_dir, f'best_{key}_model.joblib'))
        joblib.dump(vectorizer, os.path.join(models_dir, f'{key}_vectorizer.joblib'))
        
        pipeline_metrics[key] = {
            'best_model': best_name,
            'accuracy': float(best_accuracy),
            'classes': classes,
            'confusion_matrix': cm.tolist(),
            'classification_report': rep,
            'model_comparisons': {
                name: {
                    'accuracy': float(info['accuracy']),
                    'train_time': float(info['train_time'])
                }
                for name, info in results.items()
            }
        }
        
    # Save overall metrics
    with open(os.path.join(models_dir, 'metrics.json'), 'w') as f:
        json.dump(pipeline_metrics, f, indent=2)
        
    print("\nModel pipeline training complete! Saved best models, vectorizers, and metrics.json.")
    return pipeline_metrics

def explain_prediction(text, model, vectorizer, predicted_class, classes):
    """
    Computes local feature attribution (word importance) for the prediction.
    """
    cleaned = clean_text(text)
    if not cleaned:
        return []
        
    X_vec = vectorizer.transform([cleaned])
    feature_names = vectorizer.get_feature_names_out()
    
    # Get active tokens in the text
    coo = X_vec.tocoo()
    active_features = {col: val for col, val in zip(coo.col, coo.data)}
    
    if not active_features:
        return []
        
    # Get predicted class index
    try:
        class_idx = list(classes).index(predicted_class)
    except ValueError:
        class_idx = 0
        
    contributions = []
    model_name = type(model).__name__
    
    if model_name == 'LogisticRegression':
        # shape: (n_classes, n_features)
        coefs = model.coef_[class_idx]
        for col, val in active_features.items():
            contrib = val * coefs[col]
            if contrib > 0:  # Positively contributing words
                contributions.append({
                    'word': feature_names[col],
                    'importance': float(contrib)
                })
    elif model_name == 'MultinomialNB':
        # Log probability of features given class: P(x_i | C)
        # We look at the actual likelihood to make it a positive contribution: val * exp(log_prob)
        log_probs = model.feature_log_prob_[class_idx]
        for col, val in active_features.items():
            contrib = val * np.exp(log_probs[col])
            contributions.append({
                'word': feature_names[col],
                'importance': float(contrib)
            })
    elif model_name == 'RandomForestClassifier':
        # Use global feature importances scaled by TF-IDF value in the document
        importances = model.feature_importances_
        for col, val in active_features.items():
            contrib = val * importances[col]
            contributions.append({
                'word': feature_names[col],
                'importance': float(contrib)
            })
    else:
        # Fallback to pure TF-IDF weights
        for col, val in active_features.items():
            contributions.append({
                'word': feature_names[col],
                'importance': float(val)
            })
            
    # Sort descending
    contributions = sorted(contributions, key=lambda x: x['importance'], reverse=True)
    
    # Normalize importances between 0 and 100 for display
    if contributions:
        max_imp = max(x['importance'] for x in contributions)
        if max_imp > 0:
            for item in contributions:
                item['importance'] = round((item['importance'] / max_imp) * 100, 1)
        else:
            for item in contributions:
                item['importance'] = 0.0
                
    return contributions[:10]

if __name__ == '__main__':
    run_pipeline()
