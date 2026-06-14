/* ==========================================================================
   SUPPORT SPHERE AI - FRONTEND APPLICATION LOGIC
   ========================================================================== */

// Global App State
const state = {
    activeTab: 'landing',
    theme: 'dark',
    dashboardData: null,
    adminData: null,
    tickets: [],
    ticketsTotal: 0,
    ticketsPage: 1,
    ticketsLimit: 10,
    ticketsSortBy: 'Ticket ID',
    ticketsSortOrder: 'asc',
    charts: {},
    pollingInterval: null
};

// DOM Content Loaded
document.addEventListener('DOMContentLoaded', () => {
    initApp();
});

// App Initialization
function initApp() {
    // Initialize Lucide Icons
    lucide.createIcons();
    
    // Theme Initialisation
    initTheme();
    
    // Tab Navigation Setup
    setupNavigation();
    
    // Form & Input Listeners
    setupFormListeners();
    
    // Ticket Management Table Listeners
    setupTicketTableListeners();
    
    // Admin Console Setup
    setupAdminConsoleListeners();
    
    // Run Landing Page Counters
    runLandingCounters();
    
    // Initial Data Fetch
    fetchDashboardStats();
    fetchTickets();
    fetchAdminStats();
    
    // Poll admin stats/system health every 5 seconds
    setInterval(() => {
        if (state.activeTab === 'admin') {
            fetchAdminStats(true); // silent fetch
        }
    }, 5000);
}

/* --- Theme Handling --- */
function initTheme() {
    const savedTheme = localStorage.getItem('theme') || 'dark';
    state.theme = savedTheme;
    document.documentElement.setAttribute('data-theme', savedTheme);
    
    const themeBtn = document.getElementById('theme-toggle');
    themeBtn.addEventListener('click', () => {
        state.theme = state.theme === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', state.theme);
        localStorage.setItem('theme', state.theme);
        showToast(`Switched to ${state.theme === 'dark' ? 'Dark' : 'Light'} Mode`, 'info');
        
        // Recreate charts to pick up new colors if dashboard is active
        if (state.activeTab === 'dashboard') {
            renderDashboardCharts();
        }
    });
}

/* --- Routing & Tabs --- */
function setupNavigation() {
    const menuItems = document.querySelectorAll('.menu-item');
    menuItems.forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const tabName = item.getAttribute('data-tab');
            switchTab(tabName);
        });
    });
}

function switchTab(tabName) {
    state.activeTab = tabName;
    
    // Update active tab buttons in sidebar
    document.querySelectorAll('.menu-item').forEach(btn => {
        if (btn.getAttribute('data-tab') === tabName) {
            btn.classList.add('active');
        } else {
            btn.classList.remove('active');
        }
    });
    
    // Update visible view
    document.querySelectorAll('.tab-view').forEach(view => {
        if (view.id === `${tabName}-view`) {
            view.classList.add('active');
        } else {
            view.classList.remove('active');
        }
    });
    
    // Update Header page title
    const titleMap = {
        'landing': 'Welcome to SupportSphere AI',
        'dashboard': 'Executive Performance Dashboard',
        'analyzer': 'Real-Time AI Ticket Analyzer',
        'tickets': 'Ticket Management Directory',
        'admin': 'Admin Console & NLP Performance'
    };
    document.getElementById('page-title').textContent = titleMap[tabName] || 'SupportSphere AI';
    
    // Tab-specific triggers
    if (tabName === 'dashboard') {
        fetchDashboardStats();
    } else if (tabName === 'tickets') {
        fetchTickets();
    } else if (tabName === 'admin') {
        fetchAdminStats();
    } else if (tabName === 'landing') {
        runLandingCounters();
    }
}

/* --- Landing Page Counters --- */
function runLandingCounters() {
    const counters = document.querySelectorAll('.counter-value');
    counters.forEach(counter => {
        const target = parseInt(counter.getAttribute('data-target'));
        const duration = 1500; // ms
        const step = Math.ceil(target / (duration / 30));
        let current = 0;
        
        const timer = setInterval(() => {
            current += step;
            if (current >= target) {
                counter.textContent = target.toLocaleString() + (target === 99 || target === 15 ? '%' : '');
                if (target === 15) counter.textContent = '15m'; // response time formatting
                clearInterval(timer);
            } else {
                counter.textContent = current.toLocaleString();
            }
        }, 30);
    });
}

/* --- Real-Time Analyzer Console --- */
function setupFormListeners() {
    const form = document.getElementById('analyzer-form');
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        const subject = document.getElementById('ticket-subject').value;
        const description = document.getElementById('ticket-description').value;
        
        const submitBtn = document.getElementById('analyze-submit-btn');
        const emptyState = document.getElementById('analyzer-empty-state');
        const skeletonState = document.getElementById('analyzer-skeleton-state');
        const resultState = document.getElementById('analyzer-result-state');
        
        // UI Loading state
        submitBtn.disabled = true;
        submitBtn.querySelector('span').textContent = 'Analyzing Ticket...';
        emptyState.classList.add('hidden');
        resultState.classList.add('hidden');
        skeletonState.classList.remove('hidden');
        
        try {
            const res = await fetch('/api/analyze', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ subject, description })
            });
            
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Server error during analysis.');
            
            // Populate Analyzer Results
            displayAnalyzerResults(data, subject, description);
            
            skeletonState.classList.add('hidden');
            resultState.classList.remove('hidden');
            showToast('AI Analysis Completed', 'success');
        } catch (err) {
            skeletonState.classList.add('hidden');
            emptyState.classList.remove('hidden');
            showToast(err.message, 'error');
        } finally {
            submitBtn.disabled = false;
            submitBtn.querySelector('span').textContent = 'Analyze Ticket';
        }
    });
}

function displayAnalyzerResults(data, subject, description) {
    // Predicted Category & Priority
    document.getElementById('res-category').textContent = data.predicted_category;
    document.getElementById('res-category-conf').textContent = `${data.category_confidence}% Confidence`;
    document.getElementById('res-category-conf-bar').style.width = `${data.category_confidence}%`;
    
    const priEl = document.getElementById('res-priority');
    priEl.textContent = data.predicted_priority;
    priEl.className = ''; // clear classes
    priEl.classList.add(`text-${data.predicted_priority.toLowerCase()}`);
    
    document.getElementById('res-priority-conf').textContent = `${data.priority_confidence}% Confidence`;
    const priBar = document.getElementById('res-priority-conf-bar');
    priBar.className = 'progress-bar-fill';
    priBar.classList.add(`bg-${data.predicted_priority.toLowerCase()}`);
    priBar.style.width = `${data.priority_confidence}%`;
    
    // Metadata suggestions
    document.getElementById('res-department').textContent = data.suggested_department;
    document.getElementById('res-response-time').textContent = data.estimated_response_time;
    document.getElementById('res-impact').textContent = data.business_impact;
    
    const riskEl = document.getElementById('res-risk');
    riskEl.textContent = `${data.risk_level} Risk`;
    riskEl.className = 'meta-val';
    riskEl.classList.add(`text-${data.risk_level.toLowerCase() === 'high' ? 'critical' : data.risk_level.toLowerCase() === 'medium' ? 'high' : 'success'}`);
    
    // Urgency Meter
    document.getElementById('res-urgency-pct').textContent = `${data.urgency_percentage}%`;
    document.getElementById('res-urgency-bar').style.width = `${data.urgency_percentage}%`;
    
    // Workflow Next Action
    document.getElementById('res-action').textContent = data.suggested_action;
    
    // Explainable AI keywords
    const catKwContainer = document.getElementById('res-category-keywords');
    const priKwContainer = document.getElementById('res-priority-keywords');
    catKwContainer.innerHTML = '';
    priKwContainer.innerHTML = '';
    
    if (data.category_explanations.length === 0) {
        catKwContainer.innerHTML = '<span class="status-text">No active keywords found.</span>';
    } else {
        data.category_explanations.forEach(item => {
            const badge = document.createElement('div');
            badge.className = 'xai-badge-item';
            badge.innerHTML = `
                <span class="word">${item.word}</span>
                <div class="score-bar"><div class="score-fill" style="width: ${item.importance}%"></div></div>
                <span class="pct">${item.importance}%</span>
            `;
            catKwContainer.appendChild(badge);
        });
    }
    
    if (data.priority_explanations.length === 0) {
        priKwContainer.innerHTML = '<span class="status-text">No active keywords found.</span>';
    } else {
        data.priority_explanations.forEach(item => {
            const badge = document.createElement('div');
            badge.className = 'xai-badge-item';
            badge.innerHTML = `
                <span class="word">${item.word}</span>
                <div class="score-bar"><div class="score-fill bg-critical" style="width: ${item.importance}%; background-color: var(--color-high);"></div></div>
                <span class="pct">${item.importance}%</span>
            `;
            priKwContainer.appendChild(badge);
        });
    }
    
    // Text highlighting
    const highlightBox = document.getElementById('res-highlighted-text');
    let fullText = `${subject} \n ${description}`;
    
    // Combine keywords to highlight
    const allKws = new Set([
        ...data.category_explanations.map(k => k.word),
        ...data.priority_explanations.map(k => k.word)
    ]);
    
    let highlightedHtml = fullText;
    
    allKws.forEach(word => {
        // Highlight complete words in a case insensitive way
        const regex = new RegExp(`\\b(${word})\\b`, 'gi');
        highlightedHtml = highlightedHtml.replace(regex, '<span class="hl-word">$1</span>');
    });
    
    highlightBox.innerHTML = highlightedHtml.replace(/\n/g, '<br>');
}

/* --- Executive Dashboard Stats --- */
async function fetchDashboardStats() {
    try {
        const res = await fetch('/api/dashboard_stats');
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Server error.');
        
        state.dashboardData = data;
        
        // Render KPI Cards
        renderKpis(data.kpis);
        
        // Render Chart.js charts
        renderDashboardCharts();
        
        // Render AI Insights Panel
        renderInsights(data.insights);
        
    } catch (err) {
        showToast(`Stats loading failed: ${err.message}`, 'error');
    }
}

function renderKpis(kpis) {
    const kpisContainer = document.getElementById('kpis-container');
    kpisContainer.innerHTML = `
        <div class="kpi-card">
            <div class="kpi-header">
                <span class="kpi-title">Total Tickets</span>
                <i data-lucide="ticket"></i>
            </div>
            <span class="kpi-value">${kpis.total_tickets.toLocaleString()}</span>
            <div class="kpi-trend neutral">
                <i data-lucide="minus"></i>
                <span>Dataset Influx</span>
            </div>
        </div>
        <div class="kpi-card">
            <div class="kpi-header">
                <span class="kpi-title">Open Tickets</span>
                <i data-lucide="folder-open"></i>
            </div>
            <span class="kpi-value">${kpis.open_tickets.toLocaleString()}</span>
            <div class="kpi-trend down">
                <i data-lucide="trending-down"></i>
                <span>-${(kpis.open_tickets / kpis.total_tickets * 100).toFixed(1)}% Active</span>
            </div>
        </div>
        <div class="kpi-card">
            <div class="kpi-header">
                <span class="kpi-title">Critical Severity</span>
                <i data-lucide="alert-octagon"></i>
            </div>
            <span class="kpi-value">${kpis.critical_tickets.toLocaleString()}</span>
            <div class="kpi-trend up">
                <i data-lucide="trending-up"></i>
                <span>${(kpis.critical_tickets / kpis.total_tickets * 100).toFixed(1)}% High Priority</span>
            </div>
        </div>
        <div class="kpi-card">
            <div class="kpi-header">
                <span class="kpi-title">Resolved</span>
                <i data-lucide="check-circle-2"></i>
            </div>
            <span class="kpi-value">${kpis.closed_tickets.toLocaleString()}</span>
            <div class="kpi-trend up">
                <i data-lucide="trending-up"></i>
                <span>${(kpis.closed_tickets / kpis.total_tickets * 100).toFixed(1)}% Closed</span>
            </div>
        </div>
        <div class="kpi-card">
            <div class="kpi-header">
                <span class="kpi-title">CSAT Rating</span>
                <i data-lucide="smile"></i>
            </div>
            <span class="kpi-value">${kpis.avg_csat} / 5.0</span>
            <div class="kpi-trend up">
                <i data-lucide="trending-up"></i>
                <span>+2.4% vs last week</span>
            </div>
        </div>
        <div class="kpi-card">
            <div class="kpi-header">
                <span class="kpi-title">Resolution Time</span>
                <i data-lucide="clock"></i>
            </div>
            <span class="kpi-value">${kpis.avg_resolution_time} hrs</span>
            <div class="kpi-trend down">
                <i data-lucide="trending-down"></i>
                <span>-0.8 hours avg</span>
            </div>
        </div>
    `;
    lucide.createIcons();
}

function renderDashboardCharts() {
    if (!state.dashboardData) return;
    const chartsData = state.dashboardData.charts;
    const isDark = state.theme === 'dark';
    
    // Theme Colors
    const textThemeColor = isDark ? '#9CA3AF' : '#4B5563';
    const gridThemeColor = isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.05)';
    
    // Helper to destroy previous chart instances
    const cleanChart = (id) => {
        if (state.charts[id]) {
            state.charts[id].destroy();
        }
    };

    // 1. Category Distribution (Doughnut)
    cleanChart('categoryDistChart');
    const catLabels = Object.keys(chartsData.category_distribution);
    const catVals = Object.values(chartsData.category_distribution);
    state.charts['categoryDistChart'] = new Chart(document.getElementById('categoryDistChart'), {
        type: 'doughnut',
        data: {
            labels: catLabels,
            datasets: [{
                data: catVals,
                backgroundColor: ['#6366F1', '#A78BFA', '#3B82F6', '#10B981', '#EC4899'],
                borderWidth: isDark ? 2 : 1,
                borderColor: isDark ? '#090D16' : '#FFFFFF'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: { color: textThemeColor, font: { family: 'Inter', size: 10 } }
                }
            }
        }
    });

    // 2. Priority Distribution (Bar)
    cleanChart('priorityDistChart');
    const priLabels = Object.keys(chartsData.priority_distribution);
    const priVals = Object.values(chartsData.priority_distribution);
    state.charts['priorityDistChart'] = new Chart(document.getElementById('priorityDistChart'), {
        type: 'bar',
        data: {
            labels: priLabels,
            datasets: [{
                label: 'Tickets count',
                data: priVals,
                backgroundColor: ['#EF4444', '#F97316', '#3B82F6', '#10B981'],
                borderRadius: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: { grid: { display: false }, ticks: { color: textThemeColor } },
                y: { grid: { color: gridThemeColor }, ticks: { color: textThemeColor } }
            }
        }
    });

    // 3. Traffic Channel (Pie)
    cleanChart('channelDistChart');
    const chanLabels = Object.keys(chartsData.channel_distribution);
    const chanVals = Object.values(chartsData.channel_distribution);
    state.charts['channelDistChart'] = new Chart(document.getElementById('channelDistChart'), {
        type: 'pie',
        data: {
            labels: chanLabels,
            datasets: [{
                data: chanVals,
                backgroundColor: ['#4F46E5', '#F59E0B', '#10B981', '#06B6D4'],
                borderWidth: isDark ? 2 : 1,
                borderColor: isDark ? '#090D16' : '#FFFFFF'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: { color: textThemeColor, font: { family: 'Inter', size: 10 } }
                }
            }
        }
    });

    // 4. Monthly Ticket trends (Line)
    cleanChart('monthlyTrendsChart');
    const trendLabels = Object.keys(chartsData.monthly_trends);
    const trendVals = Object.values(chartsData.monthly_trends);
    state.charts['monthlyTrendsChart'] = new Chart(document.getElementById('monthlyTrendsChart'), {
        type: 'line',
        data: {
            labels: trendLabels,
            datasets: [{
                label: 'Tickets Opened',
                data: trendVals,
                borderColor: '#6366F1',
                backgroundColor: 'rgba(99, 102, 241, 0.1)',
                fill: true,
                tension: 0.3,
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: { grid: { display: false }, ticks: { color: textThemeColor } },
                y: { grid: { color: gridThemeColor }, ticks: { color: textThemeColor } }
            }
        }
    });

    // 5. CSAT Trend (Line)
    cleanChart('csatTrendsChart');
    const csatLabels = Object.keys(chartsData.csat_trends);
    const csatVals = Object.values(chartsData.csat_trends);
    state.charts['csatTrendsChart'] = new Chart(document.getElementById('csatTrendsChart'), {
        type: 'line',
        data: {
            labels: csatLabels,
            datasets: [{
                label: 'CSAT Average',
                data: csatVals,
                borderColor: '#10B981',
                backgroundColor: 'rgba(16, 185, 129, 0.1)',
                fill: true,
                tension: 0.3,
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: { grid: { display: false }, ticks: { color: textThemeColor } },
                y: { grid: { color: gridThemeColor }, ticks: { color: textThemeColor } }
            }
        }
    });
}

function renderInsights(insights) {
    const list = document.getElementById('insights-list');
    list.innerHTML = '';
    
    insights.forEach(insight => {
        const item = document.createElement('div');
        item.className = `insight-item border-${insight.type}`;
        item.innerHTML = `
            <h5>${insight.title}</h5>
            <p>${insight.description}</p>
        `;
        list.appendChild(item);
    });
}

/* --- Ticket Directory (Sorting/Filtering/Pagination) --- */
function setupTicketTableListeners() {
    // Filters & Search
    document.getElementById('apply-filters-btn').addEventListener('click', () => {
        state.ticketsPage = 1;
        fetchTickets();
    });
    
    // Live Search on Enter key
    document.getElementById('search-input').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            state.ticketsPage = 1;
            fetchTickets();
        }
    });
    
    // Sortable Headers
    document.querySelectorAll('.tickets-table th.sortable').forEach(th => {
        th.addEventListener('click', () => {
            const col = th.getAttribute('data-col');
            if (state.ticketsSortBy === col) {
                state.ticketsSortOrder = state.ticketsSortOrder === 'asc' ? 'desc' : 'asc';
            } else {
                state.ticketsSortBy = col;
                state.ticketsSortOrder = 'asc';
            }
            
            // Update Icon UI
            document.querySelectorAll('.tickets-table th i').forEach(icon => {
                icon.setAttribute('data-lucide', 'chevrons-up-down');
            });
            
            const currentIcon = th.querySelector('i');
            currentIcon.setAttribute('data-lucide', state.ticketsSortOrder === 'asc' ? 'chevron-up' : 'chevron-down');
            lucide.createIcons();
            
            fetchTickets();
        });
    });
    
    // Pagination Actions
    document.getElementById('prev-page').addEventListener('click', () => {
        if (state.ticketsPage > 1) {
            state.ticketsPage--;
            fetchTickets();
        }
    });
    
    document.getElementById('next-page').addEventListener('click', () => {
        const maxPages = Math.ceil(state.ticketsTotal / state.ticketsLimit);
        if (state.ticketsPage < maxPages) {
            state.ticketsPage++;
            fetchTickets();
        }
    });
    
    // Export CSV
    document.getElementById('export-csv-btn').addEventListener('click', exportCSV);
    
    // Export PDF (Print Friendly)
    document.getElementById('export-pdf-btn').addEventListener('click', () => {
        window.print();
    });
}

async function fetchTickets() {
    const search = document.getElementById('search-input').value;
    const category = document.getElementById('filter-category').value;
    const priority = document.getElementById('filter-priority').value;
    const status = document.getElementById('filter-status').value;
    const channel = document.getElementById('filter-channel').value;
    
    const queryParams = new URLSearchParams({
        page: state.ticketsPage,
        limit: state.ticketsLimit,
        search,
        category,
        priority,
        status,
        channel,
        sort_by: state.ticketsSortBy,
        sort_order: state.ticketsSortOrder
    });
    
    try {
        const res = await fetch(`/api/tickets?${queryParams.toString()}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Server error.');
        
        state.tickets = data.tickets;
        state.ticketsTotal = data.total_count;
        
        renderTicketsTable();
        renderPagination();
    } catch (err) {
        showToast(`Failed to load tickets: ${err.message}`, 'error');
    }
}

function renderTicketsTable() {
    const tbody = document.getElementById('tickets-table-body');
    tbody.innerHTML = '';
    
    if (state.tickets.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="8" style="text-align: center; padding: 40px; color: var(--text-muted);">
                    <i data-lucide="alert-circle" style="width: 36px; height: 36px; margin: 0 auto 12px auto; display: block;"></i>
                    No tickets found matching the filter criteria.
                </td>
            </tr>
        `;
        lucide.createIcons();
        return;
    }
    
    state.tickets.forEach(ticket => {
        const tr = document.createElement('tr');
        
        // Map priority and status styles
        const priLower = ticket['Ticket Priority'] ? ticket['Ticket Priority'].toLowerCase() : 'low';
        let statusBadgeClass = 'badge-info';
        if (ticket['Ticket Status'] === 'Open') statusBadgeClass = 'badge-indigo';
        else if (ticket['Ticket Status'] === 'Closed') statusBadgeClass = 'badge-success';
        else if (ticket['Ticket Status'] === 'Pending Customer Response') statusBadgeClass = 'badge-medium';
        
        // CSAT formatting
        let csatHtml = '<span class="text-muted">-</span>';
        if (ticket['Customer Satisfaction Rating'] !== null && ticket['Customer Satisfaction Rating'] !== undefined && ticket['Customer Satisfaction Rating'] !== '') {
            csatHtml = `
                <div class="csat-rating">
                    <i data-lucide="star"></i>
                    <span>${ticket['Customer Satisfaction Rating']}</span>
                </div>
            `;
        }
        
        tr.innerHTML = `
            <td>#${ticket['Ticket ID']}</td>
            <td>
                <span class="cust-name">${ticket['Customer Name']}</span>
                <span class="cust-email">${ticket['Customer Email']}</span>
            </td>
            <td>
                <span class="ticket-subj-row" title="${ticket['Ticket Subject']}">${ticket['Ticket Subject']}</span>
            </td>
            <td><span class="badge badge-primary">${ticket['Ticket Type']}</span></td>
            <td><span class="badge badge-${priLower}">${ticket['Ticket Priority']}</span></td>
            <td><span class="badge ${statusBadgeClass}">${ticket['Ticket Status']}</span></td>
            <td>${csatHtml}</td>
            <td>
                <button class="btn btn-outline btn-icon view-details-btn" data-id="${ticket['Ticket ID']}">
                    <i data-lucide="eye"></i>
                </button>
            </td>
        `;
        
        // Attach Modal Click Shortcut
        tr.querySelector('.view-details-btn').addEventListener('click', () => {
            openTicketModal(ticket);
        });
        
        tbody.appendChild(tr);
    });
    
    lucide.createIcons();
}

function renderPagination() {
    const totalPages = Math.ceil(state.ticketsTotal / state.ticketsLimit);
    const info = document.getElementById('pagination-info');
    const controls = document.getElementById('pagination-controls');
    
    // Pagination Info Text
    const start = state.ticketsTotal === 0 ? 0 : (state.ticketsPage - 1) * state.ticketsLimit + 1;
    const end = Math.min(state.ticketsPage * state.ticketsLimit, state.ticketsTotal);
    info.textContent = `Showing ${start}-${end} of ${state.ticketsTotal.toLocaleString()} entries`;
    
    // Clear page numbers (keep prev & next buttons)
    const prevBtn = document.getElementById('prev-page');
    const nextBtn = document.getElementById('next-page');
    
    // Toggle active state
    prevBtn.disabled = state.ticketsPage === 1;
    nextBtn.disabled = state.ticketsPage === totalPages || totalPages === 0;
    
    // Remove old numbers
    const oldNums = controls.querySelectorAll('.page-num');
    oldNums.forEach(n => n.remove());
    
    // Build new numbers (max 5 buttons around active page)
    let startPage = Math.max(1, state.ticketsPage - 2);
    let endPage = Math.min(totalPages, startPage + 4);
    if (endPage - startPage < 4) {
        startPage = Math.max(1, endPage - 4);
    }
    
    for (let p = startPage; p <= endPage; p++) {
        const pBtn = document.createElement('button');
        pBtn.className = `page-num ${p === state.ticketsPage ? 'active' : ''}`;
        pBtn.textContent = p;
        pBtn.addEventListener('click', () => {
            state.ticketsPage = p;
            fetchTickets();
        });
        controls.insertBefore(pBtn, nextBtn);
    }
}

/* --- Ticket Detail Modal --- */
function openTicketModal(ticket) {
    const modal = document.getElementById('ticket-modal');
    const detailsContainer = document.getElementById('modal-ticket-details');
    
    // Format modal contents
    detailsContainer.innerHTML = `
        <div class="modal-detail-row">
            <span>Customer Name & Email</span>
            <p><strong>${ticket['Customer Name']}</strong> (${ticket['Customer Email']})</p>
        </div>
        <div class="modal-detail-row">
            <span>Product Purchase Context</span>
            <p>${ticket['Product Purchased']} (Purchased: ${ticket['Date of Purchase']})</p>
        </div>
        <div class="modal-detail-row">
            <span>Ticket Metadata</span>
            <p>
                Category: <strong>${ticket['Ticket Type']}</strong> | 
                Priority: <strong>${ticket['Ticket Priority']}</strong> | 
                Status: <strong>${ticket['Ticket Status']}</strong> | 
                Channel: <strong>${ticket['Ticket Channel']}</strong>
            </p>
        </div>
        <div class="modal-detail-row">
            <span>Ticket Subject</span>
            <p><strong>${ticket['Ticket Subject']}</strong></p>
        </div>
        <div class="modal-detail-row">
            <span>Ticket Description</span>
            <p style="white-space: pre-line; max-height: 180px; overflow-y: auto;">${ticket['Ticket Description']}</p>
        </div>
        <div class="modal-detail-row">
            <span>Resolution Notes</span>
            <p>${ticket['Resolution'] || '<em class="text-muted">Unresolved / In Progress</em>'}</p>
        </div>
    `;
    
    // Shortcut button to trigger AI analysis
    const shortcutBtn = document.getElementById('modal-analyze-shortcut-btn');
    shortcutBtn.onclick = () => {
        closeModal();
        switchTab('analyzer');
        
        // Fill analyzer form
        document.getElementById('ticket-subject').value = ticket['Ticket Subject'];
        document.getElementById('ticket-description').value = ticket['Ticket Description'];
        
        // Submit form programmatically
        document.getElementById('analyzer-form').dispatchEvent(new Event('submit'));
    };
    
    modal.classList.remove('hidden');
}

function closeModal() {
    const modal = document.getElementById('ticket-modal');
    modal.classList.add('hidden');
}

/* --- CSV Export (Filtered Dataset) --- */
async function exportCSV() {
    const search = document.getElementById('search-input').value;
    const category = document.getElementById('filter-category').value;
    const priority = document.getElementById('filter-priority').value;
    const status = document.getElementById('filter-status').value;
    const channel = document.getElementById('filter-channel').value;
    
    // Fetch a large page representing all active items matching filters
    const queryParams = new URLSearchParams({
        page: 1,
        limit: 10000,
        search,
        category,
        priority,
        status,
        channel,
        sort_by: state.ticketsSortBy,
        sort_order: state.ticketsSortOrder
    });
    
    try {
        showToast('Generating CSV Download...', 'info');
        const res = await fetch(`/api/tickets?${queryParams.toString()}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Server error.');
        
        if (data.tickets.length === 0) {
            showToast('No records found to export.', 'warning');
            return;
        }
        
        // Generate CSV content
        const headers = ['Ticket ID', 'Customer Name', 'Customer Email', 'Ticket Type', 'Ticket Subject', 'Ticket Priority', 'Ticket Status', 'Ticket Channel', 'Customer Satisfaction Rating'];
        let csvContent = headers.join(',') + '\n';
        
        data.tickets.forEach(t => {
            const row = [
                t['Ticket ID'],
                `"${t['Customer Name']?.replace(/"/g, '""') || ''}"`,
                `"${t['Customer Email'] || ''}"`,
                `"${t['Ticket Type'] || ''}"`,
                `"${t['Ticket Subject']?.replace(/"/g, '""') || ''}"`,
                `"${t['Ticket Priority'] || ''}"`,
                `"${t['Ticket Status'] || ''}"`,
                `"${t['Ticket Channel'] || ''}"`,
                t['Customer Satisfaction Rating'] || ''
            ];
            csvContent += row.join(',') + '\n';
        });
        
        // Trigger download
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', `support_tickets_export_${Date.now()}.csv`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        
        showToast('CSV Exported successfully', 'success');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

/* --- Admin Panel & Model Training --- */
function setupAdminConsoleListeners() {
    // Model detail reports tabs
    document.querySelectorAll('.report-tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const container = btn.closest('.report-card');
            const targetTab = btn.getAttribute('data-tab-name');
            
            // Toggle active state of tabs
            container.querySelectorAll('.report-tab-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            // Toggle active content divs
            if (targetTab.includes('report')) {
                container.querySelector('[id$="report-content"]').classList.remove('hidden');
                container.querySelector('[id$="matrix-content"]').classList.add('hidden');
            } else {
                container.querySelector('[id$="report-content"]').classList.add('hidden');
                container.querySelector('[id$="matrix-content"]').classList.remove('hidden');
            }
        });
    });
    
    // Retraining trigger
    const retrainBtn = document.getElementById('retrain-btn');
    retrainBtn.addEventListener('click', triggerModelRetraining);
}

async function fetchAdminStats(silent = false) {
    try {
        const res = await fetch('/api/admin_stats');
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Server error.');
        
        state.adminData = data;
        
        // Render System health metrics
        renderSystemHealth(data.system_health);
        
        // Render Model evaluation reports
        renderModelReports(data.metrics);
        
        // Handle retraining status polling
        handleRetrainingStatus(data.system_health.retraining_status);
        
    } catch (err) {
        if (!silent) showToast(`Admin stats load failed: ${err.message}`, 'error');
    }
}

function renderSystemHealth(health) {
    document.getElementById('health-cpu').textContent = `${health.cpu}%`;
    document.getElementById('health-cpu-bar').style.width = `${health.cpu}%`;
    setBarColor(document.getElementById('health-cpu-bar'), health.cpu);
    
    document.getElementById('health-ram').textContent = `${health.ram}%`;
    document.getElementById('health-ram-bar').style.width = `${health.ram}%`;
    setBarColor(document.getElementById('health-ram-bar'), health.ram);
    
    document.getElementById('health-disk').textContent = `${health.disk}%`;
    document.getElementById('health-disk-bar').style.width = `${health.disk}%`;
    setBarColor(document.getElementById('health-disk-bar'), health.disk);
}

function setBarColor(barElement, val) {
    barElement.className = 'progress-bar-fill';
    if (val > 80) barElement.classList.add('bg-critical');
    else if (val > 60) barElement.classList.add('bg-high');
    else barElement.classList.add('bg-success');
}

function renderModelReports(metrics) {
    if (!metrics || Object.keys(metrics).length === 0) return;
    
    // 1. Accuracy display
    document.getElementById('metrics-category-acc').textContent = `${(metrics.category.accuracy * 100).toFixed(1)}%`;
    document.getElementById('metrics-category-name').textContent = `Optimal Model: ${metrics.category.best_model}`;
    
    document.getElementById('metrics-priority-acc').textContent = `${(metrics.priority.accuracy * 100).toFixed(1)}%`;
    document.getElementById('metrics-priority-name').textContent = `Optimal Model: ${metrics.priority.best_model}`;
    
    // Labels in cards
    document.getElementById('cat-model-type').textContent = metrics.category.best_model;
    document.getElementById('pri-model-type').textContent = metrics.priority.best_model;
    
    // 2. Category Report Table
    renderReportTable(document.getElementById('cat-report-body'), metrics.category.classification_report);
    
    // 3. Priority Report Table
    renderReportTable(document.getElementById('pri-report-body'), metrics.priority.classification_report);
    
    // 4. Confusion Matrices
    renderConfusionMatrix(document.getElementById('cat-matrix-grid'), metrics.category.confusion_matrix, metrics.category.classes);
    renderConfusionMatrix(document.getElementById('pri-matrix-grid'), metrics.priority.confusion_matrix, metrics.priority.classes);
}

function renderReportTable(tbody, report) {
    tbody.innerHTML = '';
    
    const metricKeys = Object.keys(report).filter(k => k !== 'accuracy');
    
    metricKeys.forEach(k => {
        const item = report[k];
        const tr = document.createElement('tr');
        
        const isOverall = ['macro avg', 'weighted avg'].includes(k);
        const displayName = isOverall ? `<strong>${k}</strong>` : k;
        
        tr.innerHTML = `
            <td>${displayName}</td>
            <td>${typeof item === 'object' ? (item.precision * 100).toFixed(1) + '%' : '-'}</td>
            <td>${typeof item === 'object' ? (item.recall * 100).toFixed(1) + '%' : '-'}</td>
            <td>${typeof item === 'object' ? (item['f1-score'] * 100).toFixed(1) + '%' : '-'}</td>
            <td>${typeof item === 'object' ? item.support.toLocaleString() : '-'}</td>
        `;
        tbody.appendChild(tr);
    });
}

function renderConfusionMatrix(container, matrix, classes) {
    container.innerHTML = '';
    
    // Find max cell value to determine shade intensity
    const maxVal = Math.max(...matrix.map(row => Math.max(...row)));
    
    // Header labels row
    const labelRow = document.createElement('div');
    labelRow.className = 'matrix-row';
    labelRow.innerHTML = `<div class="matrix-label">Actual \\ Pred</div>` + 
        classes.map(c => `<div class="matrix-cell" style="background: transparent; color: var(--text-muted); font-size:9px;" title="${c}">${c.slice(0,5)}..</div>`).join('');
    container.appendChild(labelRow);
    
    // Rows
    matrix.forEach((row, i) => {
        const rowDiv = document.createElement('div');
        rowDiv.className = 'matrix-row';
        
        let rowHtml = `<div class="matrix-label" title="${classes[i]}">${classes[i]}</div>`;
        row.forEach((cellVal, j) => {
            // Shade relative to value
            const intensity = maxVal > 0 ? cellVal / maxVal : 0;
            const bg = `rgba(99, 102, 241, ${intensity})`; // indigo shading
            const color = intensity > 0.4 ? '#FFFFFF' : 'var(--text-primary)';
            rowHtml += `
                <div class="matrix-cell" style="background: ${bg}; color: ${color};" title="Actual: ${classes[i]}, Pred: ${classes[j]} = ${cellVal}">
                    ${cellVal}
                </div>
            `;
        });
        rowDiv.innerHTML = rowHtml;
        container.appendChild(rowDiv);
    });
}

async function triggerModelRetraining() {
    try {
        const res = await fetch('/api/retrain', { method: 'POST' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Retraining start failed.');
        
        showToast('Model Retraining Process Initiated', 'info');
        handleRetrainingStatus(data.status);
    } catch (err) {
        showToast(err.message, 'error');
    }
}

function handleRetrainingStatus(status) {
    const btn = document.getElementById('retrain-btn');
    const progressContainer = document.getElementById('retrain-progress-container');
    const statusText = document.getElementById('retrain-status-text');
    const pctText = document.getElementById('retrain-pct-text');
    const barFill = document.getElementById('retrain-bar-fill');
    
    if (status.status === 'training') {
        btn.disabled = true;
        btn.querySelector('span').textContent = 'Training ML Models...';
        progressContainer.classList.remove('hidden');
        
        statusText.textContent = 'Training optimal classifiers...';
        pctText.textContent = `${status.progress}%`;
        barFill.style.width = `${status.progress}%`;
        
        // Start polling if not already active
        if (!state.pollingInterval) {
            state.pollingInterval = setInterval(async () => {
                const res = await fetch('/api/admin_stats');
                const data = await res.json();
                if (res.ok) {
                    const nextStatus = data.system_health.retraining_status;
                    handleRetrainingStatus(nextStatus);
                }
            }, 1500);
        }
    } else {
        // Complete or idle
        btn.disabled = false;
        btn.querySelector('span').textContent = 'Trigger Async Re-Training';
        progressContainer.classList.add('hidden');
        
        if (state.pollingInterval) {
            clearInterval(state.pollingInterval);
            state.pollingInterval = null;
            
            // Reload all page components
            fetchAdminStats();
            fetchDashboardStats();
            fetchTickets();
            showToast('Model retraining completed successfully!', 'success');
        }
    }
}

/* --- Toast Notifications System --- */
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    
    // Choose Lucide icon based on type
    let iconName = 'info';
    if (type === 'success') iconName = 'check-circle';
    else if (type === 'error') iconName = 'alert-triangle';
    else if (type === 'warning') iconName = 'alert-circle';
    
    toast.innerHTML = `
        <i data-lucide="${iconName}"></i>
        <span>${message}</span>
    `;
    container.appendChild(toast);
    lucide.createIcons();
    
    // Auto-remove toast
    setTimeout(() => {
        toast.style.animation = 'fadeIn 0.2s ease reverse forwards';
        setTimeout(() => {
            toast.remove();
        }, 200);
    }, 3500);
}
