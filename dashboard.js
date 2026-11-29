// ============================================
// MORGON DASHBOARD
// ============================================

// Uppdatera tid och datum
function updateDateTime() {
    const now = new Date();

    // Tid
    const hours = now.getHours().toString().padStart(2, '0');
    const minutes = now.getMinutes().toString().padStart(2, '0');
    document.getElementById('time').textContent = `${hours}:${minutes}`;

    // Datum
    const weekdays = ['Söndag', 'Måndag', 'Tisdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lördag'];
    const months = ['januari', 'februari', 'mars', 'april', 'maj', 'juni',
                    'juli', 'augusti', 'september', 'oktober', 'november', 'december'];

    const weekday = weekdays[now.getDay()];
    const day = now.getDate();
    const month = months[now.getMonth()];
    const year = now.getFullYear();

    document.getElementById('date').textContent = `${weekday} ${day} ${month} ${year}`;

    // Veckonummer
    const firstDayOfYear = new Date(now.getFullYear(), 0, 1);
    const pastDaysOfYear = (now - firstDayOfYear) / 86400000;
    const weekNumber = Math.ceil((pastDaysOfYear + firstDayOfYear.getDay() + 1) / 7);
    document.getElementById('week').textContent = `Vecka ${weekNumber}`;
}

// Hämta text via proxy – försöker allorigins /get → allorigins /raw → cors.eu.org → rss2json (som RSS XML)
// OBS: allorigins.win ger HTTP 520 (nere nov 2026) – behålls ifall det återkommer.
// OBS: cors.eu.org ger 429 från datacenter-IP:er (nere nov 2026) men kan fungera från privat IP
//      i webbläsare – behålls som steg 3.
// OBS: Sista utväg rss2json fungerar bara för RSS-flöden (ej iCal, JSON etc.).
async function fetchText(targetUrl) {
    const encoded = encodeURIComponent(targetUrl);

    // 1. allorigins.win /get – returnerar JSON-wrapper {"contents":"...","status":{...}}
    //    OBS: ger HTTP 520 (nere nov 2026) – behålls ifall det återkommer.
    try {
        const ac1 = new AbortController();
        setTimeout(() => ac1.abort(), 5000);
        const r = await fetch(`https://api.allorigins.win/get?url=${encoded}`, { signal: ac1.signal });
        if (r.ok) {
            const j = await r.json();
            const t = j.contents;
            if (t && t.trim().length > 50 && !t.includes('"error"')) return t;
        }
    } catch (_) {}

    // 2. allorigins.win /raw – direktretur av innehållet
    try {
        const ac2 = new AbortController();
        setTimeout(() => ac2.abort(), 5000);
        const r = await fetch(`https://api.allorigins.win/raw?url=${encoded}`, { signal: ac2.signal });
        if (r.ok) {
            const t = await r.text();
            if (t && t.trim().length > 50 && !t.includes('"error"')) return t;
        }
    } catch (_) {}

    // 3. cors.eu.org – returnerar innehållet direkt. 429 från datacenter-IP:er men kan
    //    fungera från webbläsare på privat IP. Bekräftat 429 nov 2026 från sandbox.
    try {
        const ac3 = new AbortController();
        setTimeout(() => ac3.abort(), 5000);
        const r = await fetch(`https://cors.eu.org/${targetUrl}`, { signal: ac3.signal });
        if (r.ok) {
            const t = await r.text();
            if (t && t.trim().length > 50 && !t.includes('"error"')) return t;
        }
    } catch (_) {}

    // 4. rss2json.com – returnerar JSON, rekonstruera minimal RSS XML
    const r3 = await fetch(`https://api.rss2json.com/v1/api.json?rss_url=${encoded}`);
    if (!r3.ok) throw new Error(`Alla proxyer misslyckades`);
    const data = await r3.json();
    if (data.status !== 'ok' || !data.items?.length) throw new Error('rss2json: inga items');
    const xmlItems = data.items.map(it =>
        `<item><title><![CDATA[${it.title || ''}]]></title><link>${it.link || ''}</link><pubDate>${it.pubDate || ''}</pubDate></item>`
    ).join('');
    return `<?xml version="1.0"?><rss version="2.0"><channel>${xmlItems}</channel></rss>`;
}

// Hämta iCal-innehåll via proxy. Separat från fetchText() eftersom rss2json
// inte kan tolka iCal-format.
// Kedja: cors.eu.org → allorigins /get → allorigins /raw
async function fetchICalText(targetUrl) {
    const encoded = encodeURIComponent(targetUrl);

    // 1. cors.eu.org – 429 från datacenter-IP:er men kan fungera från privat webbläsare
    try {
        const ac1 = new AbortController();
        setTimeout(() => ac1.abort(), 6000);
        const r = await fetch(`https://cors.eu.org/${targetUrl}`, { signal: ac1.signal });
        if (r.ok) {
            const t = await r.text();
            if (t && t.includes('BEGIN:VCALENDAR')) return t;
        }
    } catch (_) {}

    // 2. allorigins.win /get – nere nov 2026 (HTTP 520) men behålls ifall det återkommer
    try {
        const ac2 = new AbortController();
        setTimeout(() => ac2.abort(), 5000);
        const r = await fetch(`https://api.allorigins.win/get?url=${encoded}`, { signal: ac2.signal });
        if (r.ok) {
            const j = await r.json();
            const t = j.contents;
            if (t && t.includes('BEGIN:VCALENDAR')) return t;
        }
    } catch (_) {}

    // 3. allorigins.win /raw
    try {
        const ac3 = new AbortController();
        setTimeout(() => ac3.abort(), 5000);
        const r = await fetch(`https://api.allorigins.win/raw?url=${encoded}`, { signal: ac3.signal });
        if (r.ok) {
            const t = await r.text();
            if (t && t.includes('BEGIN:VCALENDAR')) return t;
        }
    } catch (_) {}

    throw new Error('Kalender: inga proxyer lyckades');
}

// Hämta väder från SMHI
async function fetchWeather() {
    try {
        const { lat, lon } = CONFIG.weather;
        // snow1g/v1 ersätte pmp3g/v2 den 31 mars 2026
        const url = `https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point/lon/${lon}/lat/${lat}/data.json`;

        const response = await fetch(url);
        const data = await response.json();

        // Första timserien är aktuellt väder
        const current = data.timeSeries[0];
        const d = current.data;

        // Nya parameternamn i snow1g/v1 API
        const temp = Math.round(d.air_temperature);
        const wind = Math.round(d.wind_speed);
        const humidity = Math.round(d.relative_humidity);
        const symbol = d.symbol_code;

        const weatherIcons = {
            1: '☀️', 2: '🌤️', 3: '⛅', 4: '🌥️', 5: '☁️', 6: '☁️',
            7: '🌫️', 8: '🌧️', 9: '🌧️', 10: '🌧️', 11: '⛈️',
            12: '🌨️', 13: '🌨️', 14: '🌨️', 15: '❄️', 16: '❄️',
            17: '❄️', 18: '🌧️', 19: '🌧️', 20: '🌧️', 21: '⛈️',
            22: '🌨️', 23: '🌨️', 24: '🌨️', 25: '❄️', 26: '❄️', 27: '❄️'
        };

        const weatherDescriptions = {
            1: 'Klart', 2: 'Lätt molnighet', 3: 'Halvklart', 4: 'Molnigt',
            5: 'Mulet', 6: 'Mulet', 7: 'Dimma', 8: 'Lätt regn',
            9: 'Regn', 10: 'Kraftigt regn', 11: 'Åskväder',
            12: 'Lätt snöblandat regn', 13: 'Snöblandat regn', 14: 'Kraftigt snöblandat regn',
            15: 'Lätt snöfall', 16: 'Snöfall', 17: 'Kraftigt snöfall',
            18: 'Lätt regnskur', 19: 'Regnskur', 20: 'Kraftig regnskur',
            21: 'Åskskur', 22: 'Lätt snöbyar', 23: 'Snöbyar', 24: 'Kraftiga snöbyar',
            25: 'Lätt snöfall', 26: 'Snöfall', 27: 'Kraftigt snöfall'
        };

        const icon = weatherIcons[symbol] || '🌡️';
        const description = weatherDescriptions[symbol] || '';

        document.getElementById('weather').innerHTML = `
            <div class="weather-main">
                <div class="weather-icon">${icon}</div>
                <div>
                    <div class="weather-temp">${temp}°C</div>
                    <div class="weather-desc">${description}</div>
                </div>
            </div>
            <div class="weather-details">
                <div class="weather-detail">Vind: <span>${wind} m/s</span></div>
                <div class="weather-detail">Luftfuktighet: <span>${humidity}%</span></div>
            </div>
        `;
    } catch (error) {
        console.error('Väderfel:', error);
        document.getElementById('weather').innerHTML = '<div class="loading">Kunde inte hämta väder</div>';
    }
}

// Hämta elpris för SE4
async function fetchElectricity() {
    try {
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');

        const url = `https://www.elprisetjustnu.se/api/v1/prices/${year}/${month}-${day}_SE4.json`;
        const response = await fetch(url);
        const data = await response.json();

        // Hitta aktuellt kvarstimspris (sedan okt 2025: 96 poster/dag, 15-min intervall)
        const currentHour = now.getHours();
        const currentQuarter = Math.floor(now.getMinutes() / 15) * 15;
        const currentPrice = data.find(p => {
            const priceTime = new Date(p.time_start);
            return priceTime.getHours() === currentHour && priceTime.getMinutes() === currentQuarter;
        }) || data.find(p => new Date(p.time_start).getHours() === currentHour);

        // Beräkna min, max och snitt för dagen
        const prices = data.map(p => p.SEK_per_kWh);
        const minPrice = Math.min(...prices);
        const maxPrice = Math.max(...prices);
        const avgPrice = prices.reduce((a, b) => a + b, 0) / prices.length;

        // Nuvarande pris i öre/kWh
        const priceOre = currentPrice ? (currentPrice.SEK_per_kWh * 100).toFixed(1) : '--';
        const minOre = (minPrice * 100).toFixed(1);
        const maxOre = (maxPrice * 100).toFixed(1);
        const avgOre = (avgPrice * 100).toFixed(1);

        // Färgklass baserat på pris
        let priceClass = 'price-low';
        if (currentPrice && currentPrice.SEK_per_kWh > 1) {
            priceClass = 'price-high';
        } else if (currentPrice && currentPrice.SEK_per_kWh > 0.5) {
            priceClass = 'price-medium';
        }

        document.getElementById('electricity').innerHTML = `
            <div class="electricity-main">
                <div class="electricity-icon">⚡</div>
                <div>
                    <div class="electricity-price ${priceClass}">${priceOre}</div>
                    <div class="electricity-unit">öre/kWh just nu</div>
                </div>
            </div>
            <div class="electricity-details">
                <div class="electricity-detail">Lägst: <span>${minOre}</span></div>
                <div class="electricity-detail">Snitt: <span>${avgOre}</span></div>
                <div class="electricity-detail">Högst: <span>${maxOre}</span></div>
            </div>
        `;
    } catch (error) {
        console.error('Elprisfel:', error);
        document.getElementById('electricity').innerHTML = '<div class="loading">Kunde inte hämta elpris</div>';
    }
}

// Renderar börsdata i DOM (används av fetchStocks)
function renderStockItem(id, name, change) {
    const isPositive = change >= 0;
    document.querySelectorAll('.stock-item')[id].innerHTML = `
        <div class="stock-name">${name}</div>
        <div class="stock-change ${isPositive ? 'positive' : 'negative'}">
            ${isPositive ? '▲' : '▼'} ${Math.abs(change).toFixed(2)}%
        </div>
    `;
}

// Hämta börsdata
// Primär källa: data/stocks.json (GitHub Actions uppdaterar varje timme via
// scripts/fetch_data.py – ingen CORS-proxy behövs, raw.githubusercontent.com
// har Access-Control-Allow-Origin: *).
// Fallback: Yahoo Finance direkt via allorigins (ger HTTP 520 nov 2026).
async function fetchStocks() {
    const NAMES = ['OMXS30', 'S&P 500', 'NASDAQ', 'Dow Jones'];
    const SYMS  = ['^OMX', '^GSPC', '^IXIC', '^DJI'];
    const DATA_URL = 'https://raw.githubusercontent.com/emillofkvist/emils-dashboard/master/data/stocks.json';

    // 1. Försök läsa från förfetchad JSON-fil (GitHub Actions, max 2h gammal)
    try {
        const r = await fetch(DATA_URL);
        if (r.ok) {
            const data = await r.json();
            const ageMs = Date.now() - new Date(data.updated).getTime();
            if (data.stocks && ageMs < 10 * 3600 * 1000) {
                data.stocks.forEach((s, i) => {
                    if (s.error) {
                        document.querySelectorAll('.stock-item')[i].innerHTML = `
                            <div class="stock-name">${s.name}</div>
                            <div class="loading">Ej tillgänglig</div>
                        `;
                    } else {
                        renderStockItem(i, s.name, s.change);
                    }
                });
                return;
            }
        }
    } catch (_) {}

    // 2. Fallback: Yahoo Finance via allorigins (ger HTTP 520 nov 2026 – behålls ifall det återkommer)
    for (let i = 0; i < SYMS.length; i++) {
        try {
            const targetUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${SYMS[i]}?interval=1d&range=2d`;
            const url = `https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}`;
            const ac = new AbortController();
            setTimeout(() => ac.abort(), 8000);
            const response = await fetch(url, { signal: ac.signal });
            const wrapper = await response.json();
            const data = JSON.parse(wrapper.contents);
            const closes = data.chart.result[0].indicators.quote[0].close.filter(c => c !== null);
            const change = ((closes[closes.length - 1] - closes[closes.length - 2]) / closes[closes.length - 2] * 100);
            renderStockItem(i, NAMES[i], change);
        } catch (error) {
            console.error(`Börsfel för ${NAMES[i]}:`, error);
            document.querySelectorAll('.stock-item')[i].innerHTML = `
                <div class="stock-name">${NAMES[i]}</div>
                <div class="loading">Ej tillgänglig</div>
            `;
        }
    }
}

// Parsa iCal-datum (YYYYMMDD eller YYYYMMDDTHHmmssZ)
function parseICalDate(dateStr) {
    if (!dateStr) return null;

    // Ta bort eventuell TZID parameter
    dateStr = dateStr.replace(/^.*:/, '');

    if (dateStr.includes('T')) {
        // Datetime format: 20240215T140000Z eller 20240215T140000
        const year = parseInt(dateStr.substr(0, 4));
        const month = parseInt(dateStr.substr(4, 2)) - 1;
        const day = parseInt(dateStr.substr(6, 2));
        const hour = parseInt(dateStr.substr(9, 2));
        const minute = parseInt(dateStr.substr(11, 2));

        if (dateStr.endsWith('Z')) {
            return new Date(Date.UTC(year, month, day, hour, minute));
        }
        return new Date(year, month, day, hour, minute);
    } else {
        // Date only format: 20240215
        const year = parseInt(dateStr.substr(0, 4));
        const month = parseInt(dateStr.substr(4, 2)) - 1;
        const day = parseInt(dateStr.substr(6, 2));
        return new Date(year, month, day);
    }
}

// Konverterar JSON-kalender-event (från data/calendar.json) till samma struktur
// som iCal-parsern nedan producerar.
function calendarEventsFromJson(jsonEvents) {
    return jsonEvents
        .map(e => {
            const startDate = parseICalDate(e.dtstart);
            if (!startDate) return null;
            const isAllDay = !e.dtstart.includes('T');
            return { summary: e.summary, start: startDate, isAllDay };
        })
        .filter(Boolean);
}

// Hämta kalender via iCal
// Primär källa: data/calendar.json (GitHub Actions uppdaterar varje timme).
// Fallback: fetchICalText() med cors.eu.org / allorigins.
async function fetchCalendar() {
    if (!CONFIG.calendar.enabled || !CONFIG.calendar.icalUrl) {
        return;
    }

    const CAL_URL = 'https://raw.githubusercontent.com/emillofkvist/emils-dashboard/master/data/calendar.json';

    // 1. Försök läsa från förfetchad JSON-fil
    try {
        const r = await fetch(CAL_URL);
        if (r.ok) {
            const data = await r.json();
            const ageMs = Date.now() - new Date(data.updated).getTime();
            if (data.events && ageMs < 10 * 3600 * 1000) {
                renderCalendarEvents(calendarEventsFromJson(data.events));
                return;
            }
        }
    } catch (_) {}

    // 2. Fallback: hämta iCal direkt via proxy
    try {
        // fetchICalText() hanterar iCal specifikt (rss2json i fetchText() stöder ej iCal)
        const icalText = await fetchICalText(CONFIG.calendar.icalUrl);

        // Parsa iCal-data
        const events = [];
        const eventBlocks = icalText.split('BEGIN:VEVENT');

        for (let i = 1; i < eventBlocks.length; i++) {
            const block = eventBlocks[i].split('END:VEVENT')[0];

            // Hantera flerradiga värden (börjar med mellanslag/tab)
            const unfoldedBlock = block.replace(/\r?\n[ \t]/g, '');
            const lines = unfoldedBlock.split(/\r?\n/);

            let summary = '';
            let dtstart = '';
            let isAllDay = false;

            for (const line of lines) {
                if (line.startsWith('SUMMARY:')) {
                    summary = line.substring(8).trim();
                } else if (line.startsWith('DTSTART')) {
                    dtstart = line.split(':').pop().trim();
                    isAllDay = line.includes('VALUE=DATE') && !line.includes('VALUE=DATE-TIME');
                }
            }

            if (summary && dtstart) {
                const startDate = parseICalDate(dtstart);
                if (startDate) {
                    events.push({
                        summary,
                        start: startDate,
                        isAllDay: isAllDay || !dtstart.includes('T')
                    });
                }
            }
        }

        renderCalendarEvents(events);
    } catch (error) {
        console.error('Kalenderfel:', error);
        document.getElementById('calendar').innerHTML = `
            <div class="setup-notice">
                Kunde inte hämta kalender: ${error.message}
            </div>
        `;
    }
}

// Renderar kalender-events i DOM (händelser inom 7 dagar)
function renderCalendarEvents(events) {
    const now = new Date();
    const weekFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const upcomingEvents = events
        .filter(e => e.start >= todayStart && e.start <= weekFromNow)
        .sort((a, b) => a.start - b.start)
        .slice(0, 10);

    if (upcomingEvents.length === 0) {
        document.getElementById('calendar').innerHTML = '<div class="loading">Inga kommande händelser</div>';
        return;
    }

    const today = new Date();
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const html = upcomingEvents.map(event => {
        const timeStr = event.isAllDay
            ? 'Heldag'
            : event.start.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });

        let dateStr;
        if (event.start.toDateString() === today.toDateString()) {
            dateStr = 'Idag';
        } else if (event.start.toDateString() === tomorrow.toDateString()) {
            dateStr = 'Imorgon';
        } else {
            dateStr = event.start.toLocaleDateString('sv-SE', { weekday: 'short', day: 'numeric', month: 'short' });
        }

        return `
            <div class="calendar-event">
                <div>
                    <div class="event-time">${timeStr}</div>
                    <div class="event-date">${dateStr}</div>
                </div>
                <div class="event-title">${event.summary}</div>
            </div>
        `;
    }).join('');

    document.getElementById('calendar').innerHTML = html;
}

// Hämta nyheter via RSS
async function fetchNews() {
    const allNews = [];

    for (const feed of CONFIG.newsFeeds) {
        try {
            const text = await fetchText(feed.url);

            const parser = new DOMParser();
            const xml = parser.parseFromString(text, 'text/xml');
            const items = xml.querySelectorAll('item');

            items.forEach((item, index) => {
                if (index < 3) { // Max 3 per källa
                    const title = item.querySelector('title')?.textContent || '';
                    const link = item.querySelector('link')?.textContent || '';
                    const pubDate = item.querySelector('pubDate')?.textContent || '';

                    allNews.push({
                        source: feed.name,
                        title: title,
                        link: link,
                        date: new Date(pubDate)
                    });
                }
            });
        } catch (error) {
            console.error(`Nyhetsfel för ${feed.name}:`, error);
        }
    }

    // Sortera efter datum (nyast först)
    allNews.sort((a, b) => b.date - a.date);

    if (allNews.length === 0) {
        document.getElementById('news').innerHTML = '<div class="loading">Kunde inte hämta nyheter</div>';
        return;
    }

    const html = allNews.slice(0, CONFIG.maxNews).map(news => {
        const timeAgo = getTimeAgo(news.date);
        return `
            <div class="news-item">
                <div class="news-source">${news.source}</div>
                <div class="news-title"><a href="${news.link}" target="_blank">${news.title}</a></div>
                <div class="news-time">${timeAgo}</div>
            </div>
        `;
    }).join('');

    document.getElementById('news').innerHTML = html;
}

// Hämta AI-nyheter (OpenAI & Anthropic)
async function fetchAiNews() {
    const allNews = [];

    for (const feed of CONFIG.aiFeeds) {
        try {
            const text = await fetchText(feed.url);

            const parser = new DOMParser();
            const xml = parser.parseFromString(text, 'text/xml');
            // Stöd både RSS (<item>) och Atom 1.0 (<entry>), t.ex. The Verge använder Atom
            let items = xml.querySelectorAll('item');
            if (items.length === 0) items = xml.querySelectorAll('entry');

            items.forEach((item, index) => {
                if (index < 2) { // Max 2 per källa
                    const title = item.querySelector('title')?.textContent || '';
                    // Atom: <link href="..."/>, RSS: <link>url</link>
                    const linkEl = item.querySelector('link');
                    const link = linkEl?.textContent?.trim() || linkEl?.getAttribute('href') || '';
                    // Atom: <published>/<updated>, RSS: <pubDate>
                    const pubDate = item.querySelector('pubDate')?.textContent ||
                                    item.querySelector('published')?.textContent ||
                                    item.querySelector('updated')?.textContent || '';

                    allNews.push({
                        source: feed.name,
                        className: feed.className,
                        title: title,
                        link: link,
                        date: new Date(pubDate)
                    });
                }
            });
        } catch (error) {
            console.error(`AI-nyhetsfel för ${feed.name}:`, error);
        }
    }

    // Sortera efter datum (nyast först)
    allNews.sort((a, b) => b.date - a.date);

    if (allNews.length === 0) {
        document.getElementById('ai-news').innerHTML = '<div class="loading">Kunde inte hämta AI-nyheter</div>';
        return;
    }

    const html = allNews.slice(0, CONFIG.maxAiNews).map(news => {
        const timeAgo = getTimeAgo(news.date);
        return `
            <div class="news-item">
                <div class="ai-source ${news.className}">${news.source}</div>
                <div class="news-title"><a href="${news.link}" target="_blank">${news.title}</a></div>
                <div class="news-time">${timeAgo}</div>
            </div>
        `;
    }).join('');

    document.getElementById('ai-news').innerHTML = html;
}

// Hämta Macworld nyheter
async function fetchMacworld() {
    try {
        const text = await fetchText(CONFIG.macworldFeed);

        const parser = new DOMParser();
        const xml = parser.parseFromString(text, 'text/xml');
        const items = xml.querySelectorAll('item');

        const news = [];
        items.forEach((item, index) => {
            if (index < CONFIG.maxMacworldNews) {
                const title = item.querySelector('title')?.textContent || '';
                const link = item.querySelector('link')?.textContent || '';
                const pubDate = item.querySelector('pubDate')?.textContent || '';

                news.push({
                    title: title,
                    link: link,
                    date: new Date(pubDate)
                });
            }
        });

        if (news.length === 0) {
            document.getElementById('macworld').innerHTML = '<div class="loading">Inga nyheter hittades</div>';
            return;
        }

        const html = news.map(item => {
            const timeAgo = getTimeAgo(item.date);
            return `
                <div class="news-item">
                    <div class="news-title"><a href="${item.link}" target="_blank">${item.title}</a></div>
                    <div class="news-time">${timeAgo}</div>
                </div>
            `;
        }).join('');

        document.getElementById('macworld').innerHTML = html;

    } catch (error) {
        console.error('Macworld-fel:', error);
        document.getElementById('macworld').innerHTML = '<div class="loading">Kunde inte hämta från Macworld</div>';
    }
}

// Hämta Koenigsegg-nyheter (Google News RSS)
// Primär källa: data/koenigsegg.json (GitHub Actions uppdaterar varje timme).
// Fallback: fetchText() med rss2json (rate-limitad av Google News nov 2026).
async function fetchKoenigsegg() {
    const KOE_URL = 'https://raw.githubusercontent.com/emillofkvist/emils-dashboard/master/data/koenigsegg.json';

    try {
        let news = [];

        // 1. Försök läsa från förfetchad JSON-fil
        let usedJson = false;
        try {
            const r = await fetch(KOE_URL);
            if (r.ok) {
                const data = await r.json();
                const ageMs = Date.now() - new Date(data.updated).getTime();
                if (data.items && data.items.length > 0 && ageMs < 10 * 3600 * 1000) {
                    data.items.slice(0, CONFIG.maxKoenigseggNews).forEach(it => {
                        news.push({ title: it.title, source: it.source, link: it.link, date: new Date(it.pubDate) });
                    });
                    usedJson = true;
                }
            }
        } catch (_) {}

        // 2. Fallback: hämta via CORS-proxy-kedja
        if (!usedJson) {
            const text = await fetchText(CONFIG.koenigseggFeed);
            const parser = new DOMParser();
            const xml = parser.parseFromString(text, 'text/xml');
            const items = xml.querySelectorAll('item');

            items.forEach((item, index) => {
                if (index < CONFIG.maxKoenigseggNews) {
                    let title = item.querySelector('title')?.textContent || '';
                    const source = item.querySelector('source')?.textContent || '';
                    if (source && title.endsWith(` - ${source}`)) {
                        title = title.slice(0, -(source.length + 3));
                    }
                    const link = item.querySelector('link')?.textContent || '';
                    const pubDate = item.querySelector('pubDate')?.textContent || '';
                    news.push({ title, source, link, date: new Date(pubDate) });
                }
            });
        }

        if (news.length === 0) {
            document.getElementById('koenigsegg').innerHTML = '<div class="loading">Inga nyheter hittades</div>';
            return;
        }

        const html = news.map(item => {
            const timeAgo = getTimeAgo(item.date);
            return `
                <div class="news-item">
                    ${item.source ? `<div class="news-source">${item.source}</div>` : ''}
                    <div class="news-title"><a href="${item.link}" target="_blank">${item.title}</a></div>
                    <div class="news-time">${timeAgo}</div>
                </div>
            `;
        }).join('');

        document.getElementById('koenigsegg').innerHTML = html;

    } catch (error) {
        console.error('Koenigsegg-fel:', error);
        document.getElementById('koenigsegg').innerHTML = '<div class="loading">Kunde inte hämta Koenigsegg-nyheter</div>';
    }
}

// Hjälpfunktion: Tid sedan
function getTimeAgo(date) {
    const now = new Date();
    const diff = now - date;
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);

    if (minutes < 60) {
        return `${minutes} min sedan`;
    } else if (hours < 24) {
        return `${hours} tim sedan`;
    } else {
        const days = Math.floor(hours / 24);
        return `${days} dag${days > 1 ? 'ar' : ''} sedan`;
    }
}

// Måndagen (UTC-midnatt) i en given ISO-vecka och år
function isoWeekMonday(year, week) {
    const jan4 = new Date(Date.UTC(year, 0, 4));
    const jan4Day = jan4.getUTCDay() || 7;
    const monday = new Date(jan4);
    monday.setUTCDate(jan4.getUTCDate() - jan4Day + 1 + (week - 1) * 7);
    return monday;
}

// astorp.se anger bara "vecka N" utan år – välj det årtal som ger ett datum
// närmast dagens datum (hanterar årsskiften runt vecka 1/52/53 korrekt)
function resolveLunchDate(week, dayOffset) {
    const now = new Date();
    const todayUTC = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    let best = null;
    let bestDiff = Infinity;
    for (const year of [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1]) {
        const date = isoWeekMonday(year, week);
        date.setUTCDate(date.getUTCDate() + dayOffset);
        const diff = Math.abs(date - todayUTC);
        if (diff < bestDiff) { bestDiff = diff; best = date; }
    }
    return new Date(best.getUTCFullYear(), best.getUTCMonth(), best.getUTCDate());
}

// Matsedel källa 1+2: astorp.se – matsedeln är inbäddad som HTML-tabeller
// direkt på skolans sida (flera veckor: "Matsedel vecka N", Dag/Lunch/Vegetariskt).
// OBS: astorp.se blockerar datacenter-IP:er – allorigins /get returnerar 500 (intern
// proxy-fel), cors.eu.org returnerar 429 (nere nov 2026). Behålls med hopp om att
// dessa proxar löser sig; proxyPrefix='allorigins-get' är specialfall för /get-endpointen.
async function bonnieLunchFromAstorp(proxyPrefix) {
    const { astorpUrl } = CONFIG.bonnieLunch;
    let html;

    if (proxyPrefix === 'allorigins-get') {
        // allorigins /get – returnerar JSON-wrapper {"contents":"..."}
        const url = `https://api.allorigins.win/get?url=${encodeURIComponent(astorpUrl)}`;
        const response = await fetch(url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const j = await response.json();
        html = j.contents;
    } else {
        const url = proxyPrefix.includes('url=')
            ? `${proxyPrefix}${encodeURIComponent(astorpUrl)}`
            : `${proxyPrefix}${astorpUrl}`;
        const response = await fetch(url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        html = await response.text();
    }
    if (!html) throw new Error('Tomt svar från proxy');
    if (!/matsedel\s+vecka/i.test(html)) throw new Error('Ingen matsedel hittad på sidan');

    const doc = new DOMParser().parseFromString(html, 'text/html');
    const dayOffsets = { 'måndag': 0, 'tisdag': 1, 'onsdag': 2, 'torsdag': 3, 'fredag': 4 };
    const days = [];

    doc.querySelectorAll('table').forEach(table => {
        const caption = table.querySelector('caption')?.textContent || '';
        const weekMatch = caption.match(/vecka\s+(\d+)/i);
        if (!weekMatch) return;
        const week = parseInt(weekMatch[1], 10);

        // <br> ger ingen textContent-mellanrumsseparation ("samt"+"kokt" blir
        // "samtkokt") – ersätt med mellanslag innan text extraheras
        const cellText = (cell) => {
            if (!cell) return '';
            const tmp = doc.createElement('div');
            tmp.innerHTML = cell.innerHTML.replace(/<br\s*\/?>/gi, ' ');
            return (tmp.textContent || '').replace(/\s+/g, ' ').trim();
        };

        table.querySelectorAll('tbody tr').forEach(row => {
            const cells = row.querySelectorAll('td');
            if (cells.length < 2) return;
            const dayOffset = dayOffsets[cells[0].textContent.trim().toLowerCase()];
            if (dayOffset === undefined) return;

            const lunch = cellText(cells[1]);
            const veg = cellText(cells[2]);
            const meals = [lunch, veg ? `Veg: ${veg}` : ''].filter(Boolean);
            if (meals.length === 0) return; // ej publicerad ännu

            days.push({ date: resolveLunchDate(week, dayOffset), meals });
        });
    });

    if (days.length === 0) throw new Error('Inga matsedelrader hittades');
    return days;
}

// Matsedel källa 3: skolmaten.se API v4 (reservlösning – bekräftat nere/404
// för Hyllinge skola aug 2026, behålls ifall det återuppstår)
async function bonnieLunchFromApi() {
    const { apiBase, school, clientToken } = CONFIG.bonnieLunch;
    const now = new Date();
    const isWeekend = now.getDay() === 0 || now.getDay() === 6;
    const ref = isWeekend ? new Date(now.getTime() + 7 * 86400000) : now;
    const target = `${apiBase}${school}?year=${ref.getFullYear()}&week=${Math.ceil((((ref - new Date(ref.getFullYear(), 0, 1)) / 86400000) + new Date(ref.getFullYear(), 0, 1).getDay() + 1) / 7)}`;

    const response = await fetch(target, { headers: { 'Accept': 'application/json', 'client-token': clientToken } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    if (!text.trim().startsWith('{')) throw new Error('Ej JSON-svar');
    const data = JSON.parse(text);
    if (!data.WeekState || !Array.isArray(data.WeekState.Days)) throw new Error('Oväntat API-format');

    return data.WeekState.Days.map(day => ({
        date: new Date(day.date),
        meals: (day.Meals || []).map(m => m && m.name).filter(Boolean)
    })).filter(d => !isNaN(d.date) && d.meals.length > 0);
}

// Hämta matsedel för Bonnie (Hyllinge skola)
// Primär källa: data/bonnie-lunch.json (GitHub Actions uppdaterar varje timme).
// Fallback: astorp.se via CORS-proxies.
async function fetchBonnieLunch() {
    const el = document.getElementById('bonnie-lunch');
    if (!el) return;

    const LUNCH_URL = 'https://raw.githubusercontent.com/emillofkvist/emils-dashboard/master/data/bonnie-lunch.json';

    // 1. Försök läsa från förfetchad JSON-fil
    let days = null;
    try {
        const r = await fetch(LUNCH_URL);
        if (r.ok) {
            const data = await r.json();
            const ageMs = Date.now() - new Date(data.updated).getTime();
            if (data.days && data.days.length > 0 && ageMs < 6 * 3600 * 1000) {
                // Konvertera ISO-datumsträngar till Date-objekt
                days = data.days.map(d => ({ date: new Date(d.date), meals: d.meals }));
            }
        }
    } catch (_) {}

    // 2. Fallback: astorp.se via CORS-proxies
    if (!days) {
        const sources = [
            () => bonnieLunchFromAstorp('allorigins-get'),       // allorigins /get (nere nov 2026)
            () => bonnieLunchFromAstorp(CONFIG.corsProxy),       // allorigins /raw (nere nov 2026)
            () => bonnieLunchFromAstorp('https://cors.eu.org/'), // cors.eu.org (429 nov 2026)
            () => bonnieLunchFromApi()                          // skolmaten.se API v4 (404 för Hyllinge)
        ];

        for (const source of sources) {
            try {
                days = await source();
                if (days) break;
            } catch (error) {
                console.warn('Matsedelkälla misslyckades, provar nästa:', error.message);
            }
        }
    }

    if (!days) {
        el.innerHTML = '<div class="loading">Kunde inte hämta matsedel</div>';
        return;
    }

    // Visa idag (eller nästa skoldag med matsedel) + dagen efter
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const upcoming = days
        .filter(d => d.date >= todayStart)
        .sort((a, b) => a.date - b.date)
        .slice(0, 2);

    if (upcoming.length === 0) {
        el.innerHTML = '<div class="loading">Ingen matsedel publicerad</div>';
        return;
    }

    const today = new Date();
    const tomorrow = new Date(today.getTime() + 86400000);

    const html = upcoming.map(day => {
        let label;
        if (day.date.toDateString() === today.toDateString()) {
            label = 'Idag';
        } else if (day.date.toDateString() === tomorrow.toDateString()) {
            label = 'Imorgon';
        } else {
            label = day.date.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'short' });
            label = label.charAt(0).toUpperCase() + label.slice(1);
        }
        const meals = day.meals.map(m => `<div class="lunch-meal">${m}</div>`).join('');
        return `<div class="lunch-week">${label}</div>${meals}`;
    }).join('<div style="height:10px"></div>');

    el.innerHTML = html;
}

// Starta dashboard
async function init() {
    updateDateTime();
    setInterval(updateDateTime, 1000);

    // Hämta all data parallellt
    await Promise.all([
        fetchWeather(),
        fetchElectricity(),
        fetchStocks(),
        fetchCalendar(),
        fetchNews(),
        fetchAiNews(),
        fetchMacworld(),
        fetchBonnieLunch(),
        fetchKoenigsegg()
    ]);
}

// Kör när sidan laddas
document.addEventListener('DOMContentLoaded', init);
