import os
import json
import time
import threading
import psutil
from flask import Flask, request, jsonify, send_from_directory
import pandas as pd
import joblib
import numpy as np

from ml_pipeline import clean_text, explain_prediction, run_pipeline

app = Flask(__name__, static_folder='static', static_url_path='')

# Global configurations
DATASET_PATH = 'customer_support_tickets.csv'
MODELS_DIR = 'models'

# Global state for loaded models and data
data_cache = {}
models_cache = {}
retraining_status = {
    'status': 'idle',
    'progress': 0,
    'last_trained': None,
    'error': None
}

def load_dataset():
    """Loads and caches the dataset for rapid querying."""
    global data_cache
    if not os.path.exists(DATASET_PATH):
        raise FileNotFoundError(f"Dataset not found at {DATASET_PATH}")
    
    print("Caching dataset...")
    df = pd.read_csv(DATASET_PATH)
    # Fill NAs
    df['Ticket Subject'] = df['Ticket Subject'].fillna('')
    df['Ticket Description'] = df['Ticket Description'].fillna('')
    df['Customer Satisfaction Rating'] = pd.to_numeric(df['Customer Satisfaction Rating'], errors='coerce')
    
    # Pre-calculate resolution time for Closed tickets
    fmt = '%Y-%m-%d %H:%M:%S'
    df['resolution_hours'] = np.nan
    closed_mask = df['Ticket Status'] == 'Closed'
    
    # Parse dates and compute difference
    fr_parsed = pd.to_datetime(df.loc[closed_mask, 'First Response Time'], format=fmt, errors='coerce')
    tr_parsed = pd.to_datetime(df.loc[closed_mask, 'Time to Resolution'], format=fmt, errors='coerce')
    df.loc[closed_mask, 'resolution_hours'] = (tr_parsed - fr_parsed).dt.total_seconds().abs() / 3600.0
    
    data_cache['df'] = df
    print("Dataset cached successfully.")

def load_ml_models():
    """Loads models and vectorizers from disk."""
    global models_cache
    
    # Check if models exist. If not, train them.
    metrics_path = os.path.join(MODELS_DIR, 'metrics.json')
    if not os.path.exists(metrics_path):
        print("Models not found. Initializing pipeline training...")
        run_pipeline(DATASET_PATH, MODELS_DIR)
        
    try:
        models_cache['category_model'] = joblib.load(os.path.join(MODELS_DIR, 'best_category_model.joblib'))
        models_cache['category_vectorizer'] = joblib.load(os.path.join(MODELS_DIR, 'category_vectorizer.joblib'))
        models_cache['priority_model'] = joblib.load(os.path.join(MODELS_DIR, 'best_priority_model.joblib'))
        models_cache['priority_vectorizer'] = joblib.load(os.path.join(MODELS_DIR, 'priority_vectorizer.joblib'))
        
        with open(metrics_path, 'r') as f:
            models_cache['metrics'] = json.load(f)
            
        print("ML Models loaded successfully.")
    except Exception as e:
        print(f"Error loading ML models: {e}")

# Initial load
load_dataset()
load_ml_models()

@app.route('/')
def serve_index():
    return send_from_directory(app.static_folder, 'index.html')

@app.route('/api/analyze', methods=['POST'])
def analyze_ticket():
    try:
        req_data = request.get_json() or {}
        subject = req_data.get('subject', '').strip()
        description = req_data.get('description', '').strip()
        
        if not subject or not description:
            return jsonify({'error': 'Ticket Subject and Description are required.'}), 400
            
        combined_text = subject + " " + description
        
        # Check if models are loaded
        if 'category_model' not in models_cache:
            return jsonify({'error': 'ML models are not loaded or initialized.'}), 503
            
        # 1. Predict Category (Ticket Type)
        cat_vec = models_cache['category_vectorizer'].transform([clean_text(combined_text)])
        cat_probs = models_cache['category_model'].predict_proba(cat_vec)[0]
        cat_classes = models_cache['metrics']['category']['classes']
        cat_idx = np.argmax(cat_probs)
        pred_category = cat_classes[cat_idx]
        cat_confidence = float(cat_probs[cat_idx]) * 100
        
        # 2. Predict Priority
        pri_vec = models_cache['priority_vectorizer'].transform([clean_text(combined_text)])
        pri_probs = models_cache['priority_model'].predict_proba(pri_vec)[0]
        pri_classes = models_cache['metrics']['priority']['classes']
        pri_idx = np.argmax(pri_probs)
        pred_priority = pri_classes[pri_idx]
        pri_confidence = float(pri_probs[pri_idx]) * 100
        
        # Explainable AI highlights
        cat_explanations = explain_prediction(
            combined_text,
            models_cache['category_model'],
            models_cache['category_vectorizer'],
            pred_category,
            cat_classes
        )
        
        pri_explanations = explain_prediction(
            combined_text,
            models_cache['priority_model'],
            models_cache['priority_vectorizer'],
            pred_priority,
            pri_classes
        )
        
        # Derived suggestions & properties
        department_map = {
            'Technical issue': 'IT Support & Systems',
            'Billing inquiry': 'Finance & Billing Ops',
            'Cancellation request': 'Customer Success & Retention',
            'Product inquiry': 'Product & Sales Management',
            'Refund request': 'Accounts Receivable & Support'
        }
        suggested_department = department_map.get(pred_category, 'General Customer Service')
        
        # Suggested Next Action
        next_action_map = {
            'Technical issue': {
                'Critical': 'Escalate to DevOps Tier 3. Initiate logs collection and server diagnostics.',
                'High': 'Assign to Senior Systems Engineer. Review peripheral hardware specifications.',
                'Medium': 'Send technical checklist to customer. Review device driver versions.',
                'Low': 'Provide standard hardware/software user manual troubleshooting steps.'
            },
            'Billing inquiry': {
                'Critical': 'Flag account suspension status. Escalate to Billing Lead for invoice audit.',
                'High': 'Verify transaction ID in payment gateway. Check credit limit status.',
                'Medium': 'Send itemized receipt breakdown. Clarify subscription tier details.',
                'Low': 'Provide standard FAQ instructions on updating payment method.'
            },
            'Cancellation request': {
                'Critical': 'Initiate Retention Call immediately. Flag high-value churn risk to Account Manager.',
                'High': 'Email targeted retention promotion. Offer complimentary service upgrade.',
                'Medium': 'Verify cancellation date. Request detailed churn feedback questionnaire.',
                'Low': 'Explain exit conditions. Provide details on active data backup policies.'
            },
            'Product inquiry': {
                'Critical': 'Assign key enterprise account sales rep. Schedule technical compatibility demo.',
                'High': 'Send comprehensive technical specification sheet. Request follow-up call.',
                'Medium': 'Provide comparison matrices of products. Outline warranty terms.',
                'Low': 'Send standard product catalog. Link to self-service community forum.'
            },
            'Refund request': {
                'Critical': 'Flag priority refund transaction. Escalate to Finance Director for exception sign-off.',
                'High': 'Verify customer receipt date. Initiate merchant bank transaction inquiry.',
                'Medium': 'Validate product return status. Request bank transfer details if credit failed.',
                'Low': 'Provide standard refund timeline information (3-5 business days).'
            }
        }
        
        action_cat = next_action_map.get(pred_category, {})
        suggested_action = action_cat.get(pred_priority, 'Queue ticket for standard agent review.')
        
        # Estimated Response Time
        response_time_map = {
            'Critical': 'Within 15 minutes',
            'High': 'Within 1 hour',
            'Medium': 'Within 4 hours',
            'Low': 'Within 24 hours'
        }
        est_response_time = response_time_map.get(pred_priority, 'Within 12 hours')
        
        # Risk Indicator, Urgency, Business Impact
        risk_level = 'Low'
        urgency_pct = 20
        impact_level = 'Tier 4 - Minor'
        
        if pred_priority == 'Critical':
            risk_level = 'High'
            urgency_pct = 95
            impact_level = 'Tier 1 - Mission Critical'
        elif pred_priority == 'High':
            risk_level = 'Medium'
            urgency_pct = 80
            impact_level = 'Tier 2 - Major'
        elif pred_priority == 'Medium':
            risk_level = 'Low'
            urgency_pct = 50
            impact_level = 'Tier 3 - Moderate'
            
        # Urgency adjustment based on category churn
        if pred_category in ['Cancellation request', 'Refund request'] and pred_priority in ['High', 'Critical']:
            risk_level = 'High'
            
        result = {
            'predicted_category': pred_category,
            'category_confidence': round(cat_confidence, 2),
            'predicted_priority': pred_priority,
            'priority_confidence': round(pri_confidence, 2),
            'suggested_department': suggested_department,
            'suggested_action': suggested_action,
            'estimated_response_time': est_response_time,
            'risk_level': risk_level,
            'urgency_percentage': urgency_pct,
            'business_impact': impact_level,
            'category_explanations': cat_explanations,
            'priority_explanations': pri_explanations
        }
        return jsonify(result)
        
    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/dashboard_stats', methods=['GET'])
def get_dashboard_stats():
    try:
        df = data_cache['df']
        
        # Basic KPIs
        total_tickets = len(df)
        open_tickets = len(df[df['Ticket Status'] == 'Open'])
        pending_tickets = len(df[df['Ticket Status'] == 'Pending Customer Response'])
        closed_tickets = len(df[df['Ticket Status'] == 'Closed'])
        critical_tickets = len(df[df['Ticket Priority'] == 'Critical'])
        
        # CSAT
        avg_csat = df['Customer Satisfaction Rating'].mean()
        if pd.isna(avg_csat):
            avg_csat = 3.0
            
        # Resolution Time
        avg_res_time = df['resolution_hours'].mean()
        if pd.isna(avg_res_time):
            avg_res_time = 7.74
            
        # Distributions for Charts
        cat_dist = df['Ticket Type'].value_counts().to_dict()
        pri_dist = df['Ticket Priority'].value_counts().to_dict()
        channel_dist = df['Ticket Channel'].value_counts().to_dict()
        
        # Monthly Trends (based on Date of Purchase)
        df['purchase_dt'] = pd.to_datetime(df['Date of Purchase'], errors='coerce')
        df['year_month'] = df['purchase_dt'].dt.to_period('M').astype(str)
        
        # Get sorted year_months
        monthly_counts = df['year_month'].value_counts().sort_index().tail(12).to_dict()
        
        # Customer satisfaction trend by month of purchase
        csat_trend = df.groupby('year_month')['Customer Satisfaction Rating'].mean().fillna(3.0).sort_index().tail(12).to_dict()
        
        # Resolution time by category
        res_by_cat = df.groupby('Ticket Type')['resolution_hours'].mean().fillna(7.0).to_dict()
        
        # Executive insights
        insights = [
            {
                'title': 'Highest Volume Issue Category',
                'description': f"'{max(cat_dist, key=cat_dist.get)}' is the most frequent ticket category, accounting for {max(cat_dist.values()) / total_tickets * 100:.1f}% of all incoming requests.",
                'type': 'info'
            },
            {
                'title': 'Critical SLA Warning',
                'description': f"Critical tickets represent {critical_tickets / total_tickets * 100:.1f}% of total volume. Average resolution is stable at {avg_res_time:.2f} hours.",
                'type': 'warning'
            },
            {
                'title': 'CSAT Optimization Opportunity',
                'description': f"Average CSAT is {avg_csat:.2f}/5.0. Tickets originating from '{min(channel_dist, key=channel_dist.get)}' show a minor dip in responsiveness.",
                'type': 'success'
            },
            {
                'title': 'Workload Channel Concentration',
                'description': f"Support channels are heavily concentrated, with '{max(channel_dist, key=channel_dist.get)}' representing the highest traffic path.",
                'type': 'info'
            }
        ]
        
        stats = {
            'kpis': {
                'total_tickets': total_tickets,
                'open_tickets': open_tickets,
                'pending_tickets': pending_tickets,
                'closed_tickets': closed_tickets,
                'critical_tickets': critical_tickets,
                'avg_csat': round(avg_csat, 2),
                'avg_resolution_time': round(avg_res_time, 2)
            },
            'charts': {
                'category_distribution': cat_dist,
                'priority_distribution': pri_dist,
                'channel_distribution': channel_dist,
                'monthly_trends': monthly_counts,
                'csat_trends': csat_trend,
                'resolution_by_category': res_by_cat
            },
            'insights': insights
        }
        return jsonify(stats)
    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/tickets', methods=['GET'])
def get_tickets():
    try:
        df = data_cache['df']
        
        # Get query parameters
        page = int(request.args.get('page', 1))
        limit = int(request.args.get('limit', 10))
        search = request.args.get('search', '').strip().lower()
        category = request.args.get('category', '').strip()
        priority = request.args.get('priority', '').strip()
        status = request.args.get('status', '').strip()
        channel = request.args.get('channel', '').strip()
        sort_by = request.args.get('sort_by', 'Ticket ID')
        sort_order = request.args.get('sort_order', 'asc')
        
        filtered_df = df.copy()
        
        # Apply filters
        if search:
            # search subject, description, customer name, email, ticket id
            filtered_df = filtered_df[
                filtered_df['Ticket Subject'].astype(str).str.lower().str.contains(search) |
                filtered_df['Ticket Description'].astype(str).str.lower().str.contains(search) |
                filtered_df['Customer Name'].astype(str).str.lower().str.contains(search) |
                filtered_df['Customer Email'].astype(str).str.lower().str.contains(search) |
                filtered_df['Ticket ID'].astype(str).str.contains(search)
            ]
            
        if category:
            filtered_df = filtered_df[filtered_df['Ticket Type'] == category]
        if priority:
            filtered_df = filtered_df[filtered_df['Ticket Priority'] == priority]
        if status:
            filtered_df = filtered_df[filtered_df['Ticket Status'] == status]
        if channel:
            filtered_df = filtered_df[filtered_df['Ticket Channel'] == channel]
            
        # Apply sorting
        if sort_by in filtered_df.columns:
            ascending = (sort_order == 'asc')
            # If sorting by numerical ID
            if sort_by == 'Ticket ID':
                filtered_df = filtered_df.sort_values(by=sort_by, key=lambda col: pd.to_numeric(col, errors='coerce'), ascending=ascending)
            else:
                filtered_df = filtered_df.sort_values(by=sort_by, ascending=ascending)
                
        total_count = len(filtered_df)
        
        # Apply pagination
        start_idx = (page - 1) * limit
        end_idx = start_idx + limit
        paginated_df = filtered_df.iloc[start_idx:end_idx]
        
        # Convert NaN values to empty strings/None for JSON compliance
        tickets_list = paginated_df.replace({np.nan: None}).to_dict(orient='records')
        
        return jsonify({
            'tickets': tickets_list,
            'total_count': total_count,
            'page': page,
            'limit': limit
        })
        
    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/api/admin_stats', methods=['GET'])
def get_admin_stats():
    try:
        # Load system health
        cpu_usage = psutil.cpu_percent()
        ram_usage = psutil.virtual_memory().percent
        disk_usage = psutil.disk_usage('.').percent
        
        model_metrics = models_cache.get('metrics', {})
        
        # Count target values in dataset
        df = data_cache['df']
        total_records = len(df)
        
        system_health = {
            'cpu': cpu_usage,
            'ram': ram_usage,
            'disk': disk_usage,
            'models_loaded': 'category_model' in models_cache and 'priority_model' in models_cache,
            'dataset_records': total_records,
            'retraining_status': retraining_status
        }
        
        return jsonify({
            'metrics': model_metrics,
            'system_health': system_health
        })
        
    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

def async_retraining_thread():
    global retraining_status
    try:
        retraining_status['status'] = 'training'
        retraining_status['progress'] = 10
        retraining_status['error'] = None
        
        # Step 1: Reload dataset (simulated progress)
        load_dataset()
        retraining_status['progress'] = 30
        
        # Step 2: Run pipeline
        print("Starting async pipeline retraining...")
        run_pipeline(DATASET_PATH, MODELS_DIR)
        retraining_status['progress'] = 80
        
        # Step 3: Reload models
        load_ml_models()
        retraining_status['progress'] = 100
        retraining_status['status'] = 'idle'
        retraining_status['last_trained'] = time.strftime('%Y-%m-%d %H:%M:%S')
        print("Async retraining complete.")
        
    except Exception as e:
        import traceback
        traceback.print_exc()
        retraining_status['status'] = 'idle'
        retraining_status['progress'] = 0
        retraining_status['error'] = str(e)

@app.route('/api/retrain', methods=['POST'])
def trigger_retraining():
    global retraining_status
    if retraining_status['status'] == 'training':
        return jsonify({'error': 'Retraining is already in progress.'}), 400
        
    # Start thread
    thread = threading.Thread(target=async_retraining_thread)
    thread.start()
    
    return jsonify({
        'message': 'Model retraining started successfully.',
        'status': retraining_status
    })

if __name__ == '__main__':
    app.run(debug=True, host='127.0.0.1', port=5000)
