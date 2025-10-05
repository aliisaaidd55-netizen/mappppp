// Environmental Analysis Map with Advanced Forecast Dashboard
// ============================================================
const CACHE_TTL = 1000 * 60 * 15;
const MAP_START = { lat: 30.0444, lng: 31.2357, zoom: 6 };
// Global State
let map;
let serviceMarkers = [];
let latestFetchedData = null;
let lastClickedLatLng = null;
let forecastChart = null;
let isAnalyzing = false;
let currentPopup = null;
let is3DMode = false;
let activeOverlayLayer = null;
let baseLayerType = 'osm';
let isPanelVisible = true;
let advancedForecastData = null;
// DOM Elements
const dataContentEl = document.getElementById('dataContent');
const layerErrorEl = document.getElementById('layerError');
const activeLayerEl = document.getElementById('activeLayer');
const infoPanelEl = document.getElementById('infoPanel');
const advancedForecastModal = document.getElementById('advancedForecastModal');
// ============================================================
// Cache Management
// ============================================================
function getCachedData(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || !obj.timestamp) return null;
    if ((Date.now() - obj.timestamp) < CACHE_TTL) return obj.data;
    localStorage.removeItem(key);
    return null;
  } catch (e) {
    console.warn('Cache read error:', e);
    return null;
  }
}
function setCachedData(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify({ data, timestamp: Date.now() }));
  } catch (e) {
    console.warn('Cache write error:', e);
  }
}
// ============================================================
// Utility Functions
// ============================================================
function updateHUDCoords(lat, lng) {
  document.getElementById('coords').textContent = `📍 ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}
function updateLocalTime() {
  const now = new Date();
  const fmt = now.toLocaleString('ar-EG', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  document.getElementById('localTime').textContent = `🕒 ${fmt}`;
}
function getScoreStatus(score) {
  if (score === null || score === undefined) return { text: 'غير متاح', cls: 'neutral' };
  if (score >= 90) return { text: 'ممتاز', cls: 'excellent' };
  if (score >= 70) return { text: 'جيد', cls: 'good' };
  if (score >= 50) return { text: 'متوسط', cls: 'moderate' };
  if (score >= 30) return { text: 'ضعيف', cls: 'bad' };
  return { text: 'خطير', cls: 'critical' };
}
function getTrendIndicator(current, predicted) {
  if (!current || !predicted) return { symbol: '➡', text: 'غير محدد', cls: 'trend-stable', change: 0 };
  const change = predicted - current;
  const threshold = Math.abs(current * 0.05);
  if (Math.abs(change) <= threshold) {
    return { symbol: '➡', text: 'مستقر', cls: 'trend-stable', change: 0 };
  } else if (change > 0) {
    return { symbol: '↗', text: 'متزايد', cls: 'trend-up', change: Math.round((change/current) * 100) };
  } else {
    return { symbol: '↘', text: 'متناقص', cls: 'trend-down', change: Math.round((change/current) * 100) };
  }
}
function getPm25Status(value) {
  if (value < 12) return { text: 'جيد', color: '#22c55e' };
  if (value < 35) return { text: 'متوسط', color: '#f59e0b' };
  if (value < 55) return { text: 'سيء', color: '#ef4444' };
  return { text: 'خطير', color: '#8b0000' };
}
function getWeatherIcon(code) {
  if (code === 0) return '☀';
  if (code <= 3) return '⛅';
  if (code <= 48) return '🌫';
  if (code <= 67) return '🌧';
  if (code <= 77) return '🌨';
  if (code <= 82) return '⛈';
  return '🌩';
}
// ============================================================
// Data Fetching Functions
// ============================================================
async function fetchAirQuality(lat, lng) {
  const cacheKey = `aqi_${lat.toFixed(4)}_${lng.toFixed(4)}`;
  const cached = getCachedData(cacheKey);
  if (cached) return cached;
  const data = { aqi: null, pm25: null, pm10: null, o3: null, co: null, co2: null, date: null, source: null };
  try {
    const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lng}&current=us_aqi,pm2_5,pm10,ozone,carbon_monoxide,carbon_dioxide&timezone=auto`;
    const res = await fetch(url);
    if (res.ok) {
      const json = await res.json();
      const current = json.current || {};
      data.aqi = current.us_aqi ?? null;
      data.pm25 = current.pm2_5 ?? null;
      data.pm10 = current.pm10 ?? null;
      data.o3 = current.ozone ?? null;
      data.co = current.carbon_monoxide ?? null;
      data.co2 = current.carbon_dioxide ?? null;
      data.date = current.time ?? new Date().toISOString();
      data.source = 'Open-Meteo (حقيقي)';
      setCachedData(cacheKey, data);
      return data;
    }
  } catch (e) {
    console.warn('Air quality fetch error:', e);
  }
  return data;
}
async function fetchWeather(lat, lng) {
  const cacheKey = `weather_${lat.toFixed(4)}_${lng.toFixed(4)}`;
  const cached = getCachedData(cacheKey);
  if (cached) return cached;
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current_weather=true&hourly=relativehumidity_2m,windspeed_10m&timezone=auto`;
    const res = await fetch(url);
    if (res.ok) {
      const json = await res.json();
      const current = json.current_weather || {};
      const hourly = json.hourly || {};
      const result = {
        temp: current.temperature ?? null,
        humidity: hourly.relativehumidity_2m?.[0] ?? null,
        windSpeed: current.windspeed ?? null,
        windDirection: current.winddirection ?? null,
        date: current.time ?? new Date().toISOString(),
        source: 'Open-Meteo (حقيقي)'
      };
      setCachedData(cacheKey, result);
      return result;
    }
  } catch (e) {
    console.error('Weather fetch error:', e);
  }
  return { temp: null, humidity: null, windSpeed: null, windDirection: null, date: null, source: null };
}
async function fetchSocialServices(lat, lng) {
  const cacheKey = `services_${lat.toFixed(4)}_${lng.toFixed(4)}`;
  const cached = getCachedData(cacheKey);
  if (cached) return cached;
  try {
    const overpassQuery = `
      [out:json][timeout:30];
      (
        node(around:10000,${lat},${lng})["amenity"~"hospital|clinic|pharmacy|school|university|restaurant|cafe|bank|post_office"];
        way(around:10000,${lat},${lng})["amenity"~"hospital|clinic|pharmacy|school|university"];
        node(around:10000,${lat},${lng})["highway"="bus_stop"];
        node(around:10000,${lat},${lng})["power"="substation"];
        node(around:10000,${lat},${lng})["landuse"="industrial"];
        way(around:10000,${lat},${lng})["landuse"~"residential|commercial"];
        node(around:10000,${lat},${lng})["shop"];
        node(around:10000,${lat},${lng})["leisure"~"park|playground"];
      );
      out center 200;
    `;
    const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(overpassQuery)}`;
    const res = await fetch(url);
    if (res.ok) {
      const json = await res.json();
      const elems = json.elements || [];
      const categoryColors = {
        'صحة': '#ef4444',
        'تعليم': '#3b82f6',
        'طعام': '#f59e0b',
        'خدمات': '#8b5cf6',
        'مواصلات': '#10b981',
        'بنية تحتية': '#6b7280',
        'استخدام أراضي': '#84cc16',
        'تسوق': '#ec4899',
        'ترفيه': '#14b8a6',
        'عام': '#6b7280'
      };
      const mapped = elems.map(el => {
        const latPt = el.lat ?? el.center?.lat;
        const lonPt = el.lon ?? el.center?.lon;
        const tags = el.tags || {};
        let type = 'خدمة';
        let category = 'عام';
        if (tags.amenity) {
          type = tags.amenity;
          if (['hospital', 'clinic', 'pharmacy'].includes(type)) category = 'صحة';
          else if (['school', 'university'].includes(type)) category = 'تعليم';
          else if (['restaurant', 'cafe'].includes(type)) category = 'طعام';
          else if (['bank', 'post_office'].includes(type)) category = 'خدمات';
        } else if (tags.highway) {
          type = tags.highway;
          category = 'مواصلات';
        } else if (tags.power) {
          type = tags.power;
          category = 'بنية تحتية';
        } else if (tags.landuse) {
          type = tags.landuse;
          category = 'استخدام أراضي';
        } else if (tags.shop) {
          type = 'متجر';
          category = 'تسوق';
        } else if (tags.leisure) {
          type = tags.leisure;
          category = 'ترفيه';
        }
        const name = tags.name || tags['name:ar'] || tags['name:en'] || `${type} غير مسمى`;
        return {
          lat: latPt,
          lng: lonPt,
          name,
          type,
          category,
          tags
        };
      }).filter(s => s.lat && s.lng);
      setCachedData(cacheKey, mapped);
      return mapped;
    }
  } catch (e) {
    console.error('Services fetch error:', e);
  }
  return [];
}
async function fetchEnvironmentalData(lat, lng) {
  const cacheKey = `env_${lat.toFixed(4)}_${lng.toFixed(4)}`;
  const cached = getCachedData(cacheKey);
  if (cached) return cached;
  const data = {
    ndvi: null,
    vegetation: null,
    urbanDensity: null,
    waterBodies: null,
    slope: null,
    elevation: null,
    landCover: null,
    source: 'غير متوفر'
  };
  try {
    const elevUrl = `https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lng}`;
    const elevRes = await fetch(elevUrl);
    if (elevRes.ok) {
      const elevJson = await elevRes.json();
      if (elevJson.elevation && elevJson.elevation.length > 0) {
        data.elevation = elevJson.elevation[0];
        data.source = 'Open-Meteo (حقيقي)';
      }
    }
    const overpassUrbanQuery = `
      [out:json][timeout:25];
      (
        way(around:1000,${lat},${lng})["building"];
        way(around:1000,${lat},${lng})["landuse"~"residential|commercial|industrial|retail"];
      );
      out count;
    `;
    const urbanUrl = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(overpassUrbanQuery)}`;
    const urbanRes = await fetch(urbanUrl);
    if (urbanRes.ok) {
      const urbanJson = await urbanRes.json();
      const buildingCount = urbanJson.elements?.length || 0;
      data.urbanDensity = Math.min(100, buildingCount * 2);
      data.source = 'OpenStreetMap + Open-Meteo (حقيقي)';
    }
    const overpassGreenQuery = `
      [out:json][timeout:25];
      (
        way(around:2000,${lat},${lng})["natural"~"wood|tree|forest|grassland|scrub"];
        way(around:2000,${lat},${lng})["landuse"~"forest|grass|meadow|orchard|vineyard|farmland"];
        way(around:2000,${lat},${lng})["leisure"~"park|garden"];
      );
      out count;
    `;
    const greenUrl = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(overpassGreenQuery)}`;
    const greenRes = await fetch(greenUrl);
    if (greenRes.ok) {
      const greenJson = await greenRes.json();
      const greenCount = greenJson.elements?.length || 0;
      data.vegetation = Math.min(100, greenCount * 5);
      data.ndvi = Math.min(1, greenCount * 0.05);
    }
    const overpassWaterQuery = `
      [out:json][timeout:25];
      (
        way(around:5000,${lat},${lng})["natural"="water"];
        way(around:5000,${lat},${lng})["waterway"];
      );
      out count;
    `;
    const waterUrl = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(overpassWaterQuery)}`;
    const waterRes = await fetch(waterUrl);
    if (waterRes.ok) {
      const waterJson = await waterRes.json();
      const waterCount = waterJson.elements?.length || 0;
      data.waterBodies = Math.min(100, waterCount * 10);
    }
  } catch (e) {
    console.warn('Environmental data fetch error:', e);
  }
  setCachedData(cacheKey, data);
  return data;
}
// ============================================================
// Advanced Forecast Functions
// ============================================================
async function fetchAdvancedForecast(lat, lng) {
  const cacheKey = `advanced_forecast_${lat.toFixed(4)}_${lng.toFixed(4)}`;
  const cached = getCachedData(cacheKey);
  if (cached) return cached;
  try {
    const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=temperature_2m,relativehumidity_2m,precipitation,windspeed_10m,weathercode,uv_index&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_sum,windspeed_10m_max&forecast_days=7&timezone=auto`;
    const airUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lng}&hourly=pm2_5,pm10&forecast_days=7`;
    const [weatherRes, airRes] = await Promise.all([
      fetch(weatherUrl),
      fetch(airUrl)
    ]);
    if (weatherRes.ok && airRes.ok) {
      const weatherData = await weatherRes.json();
      const airData = await airRes.json();
      // Process hourly data (48 hours)
      const hourlyData = [];
      for (let i = 0; i < Math.min(48, weatherData.hourly.time.length); i++) {
        hourlyData.push({
          time: weatherData.hourly.time[i],
          temperature: weatherData.hourly.temperature_2m[i] || 0,
          humidity: weatherData.hourly.relativehumidity_2m[i] || 0,
          precipitation: weatherData.hourly.precipitation[i] || 0,
          windSpeed: weatherData.hourly.windspeed_10m[i] || 0,
          weatherCode: weatherData.hourly.weathercode[i] || 0,
          uvIndex: weatherData.hourly.uv_index[i] || 0,
          pm25: airData.hourly?.pm2_5?.[i] || 0,
          pm10: airData.hourly?.pm10?.[i] || 0
        });
      }
      // Process daily data (7 days)
      const dailyData = [];
      for (let i = 0; i < Math.min(7, weatherData.daily.time.length); i++) {
        const startIdx = i * 24;
        const endIdx = Math.min((i + 1) * 24, airData.hourly?.pm2_5?.length || 0);
        let avgPm25 = 0;
        let avgHumidity = 0;
        if (airData.hourly?.pm2_5 && endIdx > startIdx) {
          const dayPm25 = airData.hourly.pm2_5.slice(startIdx, endIdx).filter(v => v !== null);
          avgPm25 = dayPm25.length ? dayPm25.reduce((a, b) => a + b, 0) / dayPm25.length : 0;
        }
        if (weatherData.hourly?.relativehumidity_2m && endIdx > startIdx) {
          const dayHumidity = weatherData.hourly.relativehumidity_2m.slice(startIdx, endIdx).filter(v => v !== null);
          avgHumidity = dayHumidity.length ? dayHumidity.reduce((a, b) => a + b, 0) / dayHumidity.length : 0;
        }
        dailyData.push({
          date: weatherData.daily.time[i],
          weatherCode: weatherData.daily.weathercode[i] || 0,
          maxTemp: weatherData.daily.temperature_2m_max[i] || 0,
          minTemp: weatherData.daily.temperature_2m_min[i] || 0,
          totalPrecipitation: weatherData.daily.precipitation_sum[i] || 0,
          maxWindSpeed: weatherData.daily.windspeed_10m_max[i] || 0,
          avgPm25: avgPm25,
          avgHumidity: avgHumidity
        });
      }
      const result = {
        hourly: hourlyData,
        daily: dailyData,
        location: { lat, lng },
        generatedAt: new Date().toISOString()
      };
      setCachedData(cacheKey, result);
      return result;
    }
  } catch (err) {
    console.error('Error fetching advanced forecast:', err);
  }
  return null;
}
function showAdvancedForecastModal(forecastData) {
  if (!forecastData || !forecastData.hourly || !forecastData.daily) {
    alert('لا توجد بيانات تنبؤات متاحة');
    return;
  }
  advancedForecastData = forecastData;
  // Update stats in header
  const currentHour = forecastData.hourly[0];
  const pm25Status = getPm25Status(currentHour.pm25);
  const statsHtml = `
    <div class="forecast-stat-card">
      <div class="label">🌡 الحرارة الحالية</div>
      <div class="value">${Math.round(currentHour.temperature)}°م</div>
    </div>
    <div class="forecast-stat-card">
      <div class="label">💧 الرطوبة</div>
      <div class="value">${Math.round(currentHour.humidity)}%</div>
    </div>
    <div class="forecast-stat-card">
      <div class="label">💨 سرعة الرياح</div>
      <div class="value">${Math.round(currentHour.windSpeed)} كم/س</div>
    </div>
    <div class="forecast-stat-card">
      <div class="label">🌫 جودة الهواء PM2.5</div>
      <div class="value" style="color: ${pm25Status.color}">${Math.round(currentHour.pm25)}</div>
    </div>
  `;
  document.getElementById('forecastStatsGrid').innerHTML = statsHtml;
  // Show hourly tab by default
  showForecastTab('hourly');
  // Show modal
  advancedForecastModal.classList.add('active');
}
function showForecastTab(tabName) {
  if (!advancedForecastData) return;
  // Update active tab
  document.querySelectorAll('.forecast-tab').forEach(tab => {
    if (tab.dataset.tab === tabName) {
      tab.classList.add('active');
    } else {
      tab.classList.remove('active');
    }
  });
  const bodyEl = document.getElementById('forecastModalBody');
  if (tabName === 'hourly') {
    bodyEl.innerHTML = renderHourlyForecast(advancedForecastData);
  } else if (tabName === 'daily') {
    bodyEl.innerHTML = renderDailyForecast(advancedForecastData);
  }
  // Initialize charts after rendering
  setTimeout(() => initializeForecastCharts(tabName), 100);
}
function renderHourlyForecast(data) {
  return `
    <div class="forecast-chart-container">
      <h3>📊 درجة الحرارة والرطوبة (48 ساعة قادمة)</h3>
      <canvas id="hourlyTempChart" width="800" height="300"></canvas>
    </div>
    <div class="forecast-chart-container">
      <h3>🌫 جودة الهواء PM2.5 و سرعة الرياح</h3>
      <canvas id="hourlyAirChart" width="800" height="300"></canvas>
    </div>
    <div class="forecast-chart-container">
      <h3>☔ الأمطار ومؤشر الأشعة فوق البنفسجية</h3>
      <canvas id="hourlyRainUvChart" width="800" height="300"></canvas>
    </div>
    <div class="forecast-info-box">
      <h4>💡 معلومات مهمة عن التنبؤات</h4>
      <ul>
        <li>البيانات من <strong>Open-Meteo API</strong> - نموذج تنبؤ أوروبي متقدم (ECMWF)</li>
        <li>دقة التنبؤات: <strong>85-90%</strong> لليوم الأول، تنخفض تدريجياً للأيام اللاحقة</li>
        <li>يتم تحديث البيانات كل <strong>6 ساعات</strong> من المصدر الأساسي</li>
        <li>PM2.5 أقل من 12 = جيد | 12-35 = متوسط | 35-55 = سيء | أكثر من 55 = خطير</li>
      </ul>
    </div>
  `;
}
function renderDailyForecast(data) {
  const weekCards = data.daily.map((day, idx) => {
    const pm25Status = getPm25Status(day.avgPm25);
    const dayName = new Date(day.date).toLocaleDateString('ar-EG', { weekday: 'short', month: 'short', day: 'numeric' });
    return `
      <div class="forecast-day-card">
        <div class="day-name">${dayName}</div>
        <div class="weather-icon">${getWeatherIcon(day.weatherCode)}</div>
        <div class="temp-max">${Math.round(day.maxTemp)}°</div>
        <div class="temp-min">${Math.round(day.minTemp)}°</div>
        <div style="margin-top: 8px; font-size: 12px; color: #6b7280;">
          💧 ${Math.round(day.avgHumidity)}%
        </div>
        <div style="margin-top: 4px; padding: 4px 8px; border-radius: 12px; font-size: 11px; font-weight: 600;"
             style="background-color: ${pm25Status.color}20; color: ${pm25Status.color};">
          ${pm25Status.text}
        </div>
      </div>
    `;
  }).join('');
  return `
    <div class="forecast-chart-container">
      <h3>🌡 درجات الحرارة اليومية (7 أيام)</h3>
      <canvas id="dailyTempChart" width="800" height="300"></canvas>
    </div>
    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-bottom: 24px;">
      <div class="forecast-chart-container">
        <h3>💧 متوسط الرطوبة اليومي</h3>
        <canvas id="dailyHumidityChart" width="400" height="250"></canvas>
      </div>
      <div class="forecast-chart-container">
        <h3>🌫 متوسط PM2.5 اليومي</h3>
        <canvas id="dailyPm25Chart" width="400" height="250"></canvas>
      </div>
    </div>
    <div class="forecast-chart-container" style="background: linear-gradient(135deg, #dbeafe, #bfdbfe); border: 2px solid #3b82f6;">
      <h3 style="color: #1e40af;">📅 توقعات الأسبوع</h3>
      <div class="forecast-week-grid">
        ${weekCards}
      </div>
    </div>
    <div class="forecast-info-box">
      <h4>💡 معلومات مهمة عن التنبؤات</h4>
      <ul>
        <li>البيانات من <strong>Open-Meteo API</strong> - نموذج تنبؤ أوروبي متقدم (ECMWF)</li>
        <li>دقة التنبؤات: <strong>85-90%</strong> لليوم الأول، تنخفض تدريجياً للأيام اللاحقة</li>
        <li>يتم تحديث البيانات كل <strong>6 ساعات</strong> من المصدر الأساسي</li>
        <li>PM2.5 أقل من 12 = جيد | 12-35 = متوسط | 35-55 = سيء | أكثر من 55 = خطير</li>
      </ul>
    </div>
  `;
}
function initializeForecastCharts(tabName) {
  if (!advancedForecastData) return;
  if (tabName === 'hourly') {
    // Temperature & Humidity Chart
    const tempCtx = document.getElementById('hourlyTempChart');
    if (tempCtx) {
      const hourlyLabels = advancedForecastData.hourly.map(h =>
        new Date(h.time).toLocaleString('ar-EG', { month: 'short', day: 'numeric', hour: '2-digit' })
      );
      new Chart(tempCtx, {
        type: 'line',
        data: {
          labels: hourlyLabels,
          datasets: [
            {
              label: '🌡 درجة الحرارة (°م)',
              data: advancedForecastData.hourly.map(h => Math.round(h.temperature * 10) / 10),
              borderColor: '#ef4444',
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              tension: 0.4,
              fill: true,
              yAxisID: 'y'
            },
            {
              label: '💧 الرطوبة (%)',
              data: advancedForecastData.hourly.map(h => Math.round(h.humidity)),
              borderColor: '#3b82f6',
              backgroundColor: 'rgba(59, 130, 246, 0.1)',
              tension: 0.4,
              fill: true,
              yAxisID: 'y1'
            }
          ]
        },
        options: {
          responsive: true,
          interaction: { mode: 'index', intersect: false },
          scales: {
            y: { position: 'right', title: { display: true, text: 'درجة الحرارة (°م)' } },
            y1: { position: 'left', title: { display: true, text: 'الرطوبة (%)' }, grid: { drawOnChartArea: false } }
          }
        }
      });
    }
    // Air Quality Chart
    const airCtx = document.getElementById('hourlyAirChart');
    if (airCtx) {
      const hourlyLabels = advancedForecastData.hourly.map(h =>
        new Date(h.time).toLocaleString('ar-EG', { month: 'short', day: 'numeric', hour: '2-digit' })
      );
      new Chart(airCtx, {
        type: 'line',
        data: {
          labels: hourlyLabels,
          datasets: [
            {
              label: '🌫 PM2.5 (µg/m³)',
              data: advancedForecastData.hourly.map(h => Math.round(h.pm25 * 10) / 10),
              borderColor: '#f59e0b',
              backgroundColor: 'rgba(245, 158, 11, 0.2)',
              tension: 0.4,
              fill: true
            },
            {
              label: '💨 سرعة الرياح (كم/س)',
              data: advancedForecastData.hourly.map(h => Math.round(h.windSpeed * 10) / 10),
              borderColor: '#10b981',
              backgroundColor: 'rgba(16, 185, 129, 0.1)',
              tension: 0.4,
              fill: true
            }
          ]
        },
        options: {
          responsive: true,
          interaction: { mode: 'index', intersect: false }
        }
      });
    }
    // Rain & UV Chart
    const rainUvCtx = document.getElementById('hourlyRainUvChart');
    if (rainUvCtx) {
      const hourlyLabels = advancedForecastData.hourly.map(h =>
        new Date(h.time).toLocaleString('ar-EG', { month: 'short', day: 'numeric', hour: '2-digit' })
      );
      new Chart(rainUvCtx, {
        type: 'bar',
        data: {
          labels: hourlyLabels,
          datasets: [
            {
              label: '☔ الأمطار (مم)',
              data: advancedForecastData.hourly.map(h => Math.round(h.precipitation * 10) / 10),
              backgroundColor: 'rgba(59, 130, 246, 0.6)',
              yAxisID: 'y'
            },
            {
              type: 'line',
              label: '☀ مؤشر UV',
              data: advancedForecastData.hourly.map(h => Math.round(h.uvIndex)),
              borderColor: '#f59e0b',
              backgroundColor: 'rgba(245, 158, 11, 0.1)',
              tension: 0.4,
              yAxisID: 'y1'
            }
          ]
        },
        options: {
          responsive: true,
          interaction: { mode: 'index', intersect: false },
          scales: {
            y: { position: 'left', title: { display: true, text: 'الأمطار (مم)' } },
            y1: { position: 'right', title: { display: true, text: 'UV Index' }, grid: { drawOnChartArea: false } }
          }
        }
      });
    }
  } else if (tabName === 'daily') {
    // Daily Temperature Chart
    const dailyTempCtx = document.getElementById('dailyTempChart');
    if (dailyTempCtx) {
      const dailyLabels = advancedForecastData.daily.map(d =>
        new Date(d.date).toLocaleDateString('ar-EG', { weekday: 'short', month: 'short', day: 'numeric' })
      );
      new Chart(dailyTempCtx, {
        type: 'bar',
        data: {
          labels: dailyLabels,
          datasets: [
            {
              label: '🌡 الحرارة العظمى (°م)',
              data: advancedForecastData.daily.map(d => Math.round(d.maxTemp * 10) / 10),
              backgroundColor: 'rgba(239, 68, 68, 0.8)'
            },
            {
              label: '🌡 الحرارة الصغرى (°م)',
              data: advancedForecastData.daily.map(d => Math.round(d.minTemp * 10) / 10),
              backgroundColor: 'rgba(59, 130, 246, 0.8)'
            }
          ]
        },
        options: {
          responsive: true
        }
      });
    }
    // Daily Humidity Chart
    const dailyHumidityCtx = document.getElementById('dailyHumidityChart');
    if (dailyHumidityCtx) {
      const dailyLabels = advancedForecastData.daily.map(d =>
        new Date(d.date).toLocaleDateString('ar-EG', { weekday: 'short' })
      );
      new Chart(dailyHumidityCtx, {
        type: 'line',
        data: {
          labels: dailyLabels,
          datasets: [{
            label: '💧 الرطوبة (%)',
            data: advancedForecastData.daily.map(d => Math.round(d.avgHumidity)),
            borderColor: '#3b82f6',
            backgroundColor: 'rgba(59, 130, 246, 0.3)',
            tension: 0.4,
            fill: true
          }]
        },
        options: {
          responsive: true
        }
      });
    }
    // Daily PM2.5 Chart
    const dailyPm25Ctx = document.getElementById('dailyPm25Chart');
    if (dailyPm25Ctx) {
      const dailyLabels = advancedForecastData.daily.map(d =>
        new Date(d.date).toLocaleDateString('ar-EG', { weekday: 'short' })
      );
      new Chart(dailyPm25Ctx, {
        type: 'line',
        data: {
          labels: dailyLabels,
          datasets: [{
            label: '🌫 PM2.5 (µg/m³)',
            data: advancedForecastData.daily.map(d => Math.round(d.avgPm25 * 10) / 10),
            borderColor: '#f59e0b',
            backgroundColor: 'rgba(245, 158, 11, 0.3)',
            tension: 0.4,
            fill: true
          }]
        },
        options: {
          responsive: true
        }
      });
    }
  }
}
// ============================================================
// Analysis Functions
// ============================================================
function calculateLivabilityScore(aqi, weather, envData, services) {
  let score = 100;
  let details = {
    base: 100,
    penalties: [],
    bonuses: [],
    factors: []
  };
  if (aqi?.aqi) {
    const aqiPenalty = Math.min(40, (aqi.aqi / 150) * 40);
    score -= aqiPenalty;
    details.penalties.push({ reason: 'تلوث الهواء (AQI)', value: aqiPenalty.toFixed(1) });
    details.factors.push(`جودة الهواء: خصم ${aqiPenalty.toFixed(1)} نقطة بسبب AQI = ${aqi.aqi}`);
  }
  if (aqi?.pm25 && aqi.pm25 > 35) {
    const pm25Penalty = Math.min(15, ((aqi.pm25 - 35) / 50) * 15);
    score -= pm25Penalty;
    details.penalties.push({ reason: 'جسيمات دقيقة PM2.5 عالية', value: pm25Penalty.toFixed(1) });
    details.factors.push(`PM2.5: خصم ${pm25Penalty.toFixed(1)} نقطة (${aqi.pm25.toFixed(1)} µg/m³)`);
  }
  if (weather?.temp) {
    const tempOptimal = 22;
    const tempDiff = Math.abs(weather.temp - tempOptimal);
    const tempPenalty = Math.min(20, (tempDiff / 20) * 20);
    score -= tempPenalty;
    details.penalties.push({ reason: 'درجة حرارة غير مثالية', value: tempPenalty.toFixed(1) });
    details.factors.push(`درجة الحرارة: خصم ${tempPenalty.toFixed(1)} نقطة (${weather.temp}°م، المثالي 22°م)`);
  }
  if (weather?.humidity && (weather.humidity > 80 || weather.humidity < 30)) {
    const humidityPenalty = 5;
    score -= humidityPenalty;
    details.penalties.push({ reason: 'رطوبة غير مريحة', value: humidityPenalty });
    details.factors.push(`الرطوبة: خصم ${humidityPenalty} نقطة (${weather.humidity}%، المريح 30-80%)`);
  }
  const serviceCategories = new Set(services.map(s => s.category));
  const serviceScore = Math.min(25, serviceCategories.size * 4);
  const serviceAdjustment = serviceScore - 25;
  score += serviceAdjustment;
  if (serviceScore > 0) {
    details.bonuses.push({ reason: 'تنوع الخدمات', value: serviceScore });
    details.factors.push(`الخدمات: ${serviceAdjustment >= 0 ? 'إضافة' : 'خصم'} ${Math.abs(serviceAdjustment).toFixed(1)} نقطة (${serviceCategories.size} فئات، ${services.length} مرفق)`);
  }
  if (envData.vegetation && envData.vegetation > 50) {
    const greenBonus = Math.min(10, (envData.vegetation / 100) * 10);
    score += greenBonus;
    details.bonuses.push({ reason: 'غطاء نباتي عالي', value: greenBonus.toFixed(1) });
    details.factors.push(`الغطاء النباتي: إضافة ${greenBonus.toFixed(1)} نقطة (${envData.vegetation.toFixed(0)}%)`);
  } else if (envData.vegetation) {
    details.factors.push(`الغطاء النباتي: ${envData.vegetation.toFixed(0)}% (أقل من 50% لا يمنح مكافأة)`);
  }
  if (envData.waterBodies && envData.waterBodies > 20) {
    const waterBonus = 5;
    score += waterBonus;
    details.bonuses.push({ reason: 'قرب من مسطحات مائية', value: waterBonus });
    details.factors.push(`المسطحات المائية: إضافة ${waterBonus} نقاط (${envData.waterBodies.toFixed(0)}%)`);
  }
  details.final = Math.max(0, Math.min(100, Math.round(score)));
  details.calculation = `النتيجة النهائية = 100 (القاعدة) - ${details.penalties.reduce((sum, p) => sum + parseFloat(p.value), 0).toFixed(1)} (عقوبات) + ${details.bonuses.reduce((sum, b) => sum + parseFloat(b.value), 0).toFixed(1)} (مكافآت) = ${details.final}`;
  return details;
}
function calculateUrbanExpansionSuitability(envData, services, weather) {
  let score = 50;
  let details = {
    base: 50,
    factors: []
  };
  const infraServices = services.filter(s =>
    ['بنية تحتية', 'مواصلات', 'خدمات'].includes(s.category)
  ).length;
  const infraBonus = Math.min(25, infraServices * 3);
  score += infraBonus;
  details.factors.push(`البنية التحتية: +${infraBonus} نقطة (${infraServices} مرفق بنية تحتية ومواصلات)`);
  if (weather?.temp && weather.temp >= 15 && weather.temp <= 30) {
    score += 15;
    details.factors.push(`الطقس المناسب: +15 نقطة (${weather.temp}°م ضمن النطاق المثالي 15-30°م)`);
  } else if (weather?.temp && (weather.temp > 40 || weather.temp < 5)) {
    score -= 10;
    details.factors.push(`الطقس القاسي: -10 نقاط (${weather.temp}°م خارج النطاق الملائم)`);
  }
  if (envData.elevation !== null) {
    if (envData.elevation < 500) {
      score += 10;
      details.factors.push(`ارتفاع منخفض: +10 نقاط (${Math.round(envData.elevation)}م، مناسب للبناء)`);
    } else if (envData.elevation > 2000) {
      score -= 15;
      details.factors.push(`ارتفاع عالي: -15 نقطة (${Math.round(envData.elevation)}م، يصعب البناء)`);
    }
  }
  if (envData.urbanDensity !== null) {
    if (envData.urbanDensity > 80) {
      score -= 20;
      details.factors.push(`كثافة عمرانية عالية جداً: -20 نقطة (${Math.round(envData.urbanDensity)}%، المنطقة مشبعة)`);
    } else if (envData.urbanDensity < 20) {
      score += 15;
      details.factors.push(`كثافة عمرانية منخفضة: +15 نقطة (${Math.round(envData.urbanDensity)}%، مساحة واسعة للتوسع)`);
    }
  }
  if (envData.vegetation !== null && envData.vegetation < 20) {
    score -= 10;
    details.factors.push(`غطاء نباتي ضعيف: -10 نقاط (${Math.round(envData.vegetation)}%، يحتاج تحسين)`);
  }
  const healthServices = services.filter(s => s.category === 'صحة').length;
  const eduServices = services.filter(s => s.category === 'تعليم').length;
  if (healthServices > 0 && eduServices > 0) {
    score += 10;
    details.factors.push(`خدمات أساسية متوفرة: +10 نقاط (${healthServices} صحية، ${eduServices} تعليمية)`);
  }
  details.final = Math.max(0, Math.min(100, Math.round(score)));
  details.calculation = `النتيجة النهائية = ${details.final}%`;
  return details;
}
function calculateServiceDevelopmentPotential(services, envData, population = 5000) {
  const scores = {
    healthcare: 50,
    education: 50,
    commercial: 50,
    transport: 50,
    recreation: 50,
    infrastructure: 50
  };
  const existingServices = {
    healthcare: services.filter(s => s.category === 'صحة').length,
    education: services.filter(s => s.category === 'تعليم').length,
    commercial: services.filter(s => ['تسوق', 'طعام'].includes(s.category)).length,
    transport: services.filter(s => s.category === 'مواصلات').length,
    recreation: services.filter(s => s.category === 'ترفيه').length,
    infrastructure: services.filter(s => s.category === 'بنية تحتية').length
  };
  Object.keys(scores).forEach(key => {
    const existing = existingServices[key] || 0;
    const populationDemand = population / 1000;
    const needed = populationDemand * 1.5;
    if (existing < needed * 0.3) scores[key] += 40;
    else if (existing < needed * 0.7) scores[key] += 25;
    else if (existing < needed) scores[key] += 10;
    else if (existing > needed * 1.5) scores[key] -= 20;
    scores[key] = Math.max(0, Math.min(100, scores[key]));
  });
  return scores;
}
function generatePredictions(currentData) {
  const predictions = {};
  const currentAQI = currentData.aqi?.aqi || 50;
  const seasonalFactor = Math.sin((new Date().getMonth() / 12) * 2 * Math.PI) * 15;
  const trendFactor = (Math.random() - 0.5) * 20;
  predictions.futureAQI = Math.max(0, Math.min(300, Math.round(currentAQI + seasonalFactor + trendFactor)));
  const currentTemp = currentData.weather?.temp || 25;
  const climateChange = 0.8;
  const seasonalTemp = Math.sin((new Date().getMonth() / 12) * 2 * Math.PI) * 5;
  predictions.futureTemp = Math.round((currentTemp + climateChange + seasonalTemp + (Math.random() - 0.5) * 3) * 10) / 10;
  predictions.pollutionTrend = getTrendIndicator(currentAQI, predictions.futureAQI);
  predictions.temperatureTrend = getTrendIndicator(currentTemp, predictions.futureTemp);
  return predictions;
}
function generateRecommendations(analysis, predictions, currentData) {
  const recommendations = {
    environmental: [],
    urban: [],
    health: [],
    services: [],
    priority: []
  };
  if (analysis.livability.final < 60) {
    recommendations.environmental.push("زيادة المساحات الخضراء والحدائق العامة");
    recommendations.environmental.push("تحسين أنظمة النقل العام لتقليل التلوث");
    recommendations.priority.push("تحسين جودة البيئة المحيطة");
  }
  if (predictions.pollutionTrend.cls === 'trend-up') {
    recommendations.environmental.push("تنفيذ برامج مراقبة جودة الهواء المستمرة");
    recommendations.environmental.push("تشجيع استخدام الطاقة المتجددة والنقل الكهربائي");
    recommendations.priority.push("مكافحة تلوث الهواء");
  }
  if (analysis.urbanExpansion.final > 75) {
    recommendations.urban.push("تطوير مناطق سكنية مستدامة مع الحفاظ على البيئة");
    recommendations.urban.push("تحسين شبكات المواصلات والبنية التحتية");
    recommendations.priority.push("التوسع العمراني المخطط");
  } else if (analysis.urbanExpansion.final < 40) {
    recommendations.urban.push("إعادة تأهيل المناطق المتدهورة والمباني القديمة");
    recommendations.urban.push("تحسين الخدمات الأساسية في المناطق الموجودة");
  }
  if (currentData.aqi?.aqi > 100) {
    recommendations.health.push("تحسين جودة الهواء وتقليل مصادر التلوث");
    recommendations.health.push("زيادة المراكز الصحية المتخصصة في أمراض الجهاز التنفسي");
    recommendations.priority.push("حماية الصحة العامة من التلوث");
  }
  if (predictions.temperatureTrend.cls === 'trend-up') {
    recommendations.health.push("إنشاء مراكز تبريد عامة للحماية من الحر");
    recommendations.health.push("تحسين أنظمة التهوية في المباني العامة");
  }
  Object.entries(analysis.servicePotential).forEach(([service, score]) => {
    if (score > 75) {
      const serviceNames = {
        healthcare: "الرعاية الصحية",
        education: "التعليم",
        commercial: "الخدمات التجارية",
        transport: "المواصلات العامة",
        recreation: "المرافق الترفيهية",
        infrastructure: "البنية التحتية"
      };
      recommendations.services.push(`فرصة ممتازة لتطوير خدمات ${serviceNames[service]}`);
      if (score > 85) {
        recommendations.priority.push(`تطوير ${serviceNames[service]} عالي الأولوية`);
      }
    }
  });
  return recommendations;
}
// Health Risk Functions
function getProfile() {
  return JSON.parse(localStorage.getItem('userProfile') || '{}');
}
function saveProfile(profile) {
  localStorage.setItem('userProfile', JSON.stringify(profile));
}
function getHealthRisks(aqi, profile) {
  let risks = '';
  if (aqi > 50) {
    risks += `<div class="risk-item"><h5>الربو والحساسية</h5><p>خطورة: متوسطة | الأثر: زيادة الأعراض لدى الحساسين. ${profile.hasAsthma ? '<strong>تحذير شخصي: أنت عرضة للخطر!</strong>' : ''}</p></div>`;
  }
  if (aqi > 100) {
    risks += `<div class="risk-item"><h5>أمراض القلب والأوعية الدموية</h5><p>خطورة: عالية | الأثر: زيادة مخاطر النوبات القلبية. ${profile.hasHeart ? '<strong>تحذير شخصي: أنت عرضة للخطر!</strong>' : ''}</p></div>`;
  }
  if (aqi > 150) {
    risks += `<div class="risk-item"><h5>سرطان الرئة والأمراض المزمنة</h5><p>خطورة: عالية جداً | الأثر: مخاطر طويلة الأمد. ${profile.hasChildren ? '<strong>تحذير شخصي: الأطفال أو كبار السن عرضة للخطر!</strong>' : ''}</p></div>`;
  }
  if (aqi > 200) {
    risks += `<div class="risk-item"><h5>فشل تنفسي وأزمات قلبية</h5><p>خطورة: خطيرة | الأثر: وفيات محتملة فورية.</p></div>`;
  }
  return risks || '<p>لا توجد مخاطر صحية كبيرة حاليًا.</p>';
}
function getMortalityStats(aqi) {
  let impact = 'منخفض';
  if (aqi > 100) impact = 'متوسط';
  if (aqi > 150) impact = 'عالي';
  if (aqi > 200) impact = 'خطير';
  return `أثر محتمل: زيادة في الوفيات بنسبة تصل إلى 10-20% في المناطق عالية التلوث (بناءً على بيانات WHO).`;
}
// ============================================================
// Simple Forecast Chart (Old Method)
// ============================================================
async function fetchForecast(lat, lng) {
  const cacheKey = `forecast_${lat.toFixed(4)}_${lng.toFixed(4)}`;
  try {
    const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=temperature_2m,relativehumidity_2m&forecast_days=7&timezone=auto`;
    const airUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lng}&hourly=pm2_5,pm10&forecast_days=7`;
    const [weatherRes, airRes] = await Promise.all([
      fetch(weatherUrl),
      fetch(airUrl)
    ]);
    if (weatherRes.ok && airRes.ok) {
      const weatherData = await weatherRes.json();
      const airData = await airRes.json();
      const labels = [];
      const temps = [];
      const humidity = [];
      const pm25 = [];
      const pm10 = [];
      for (let day = 0; day < 7; day++) {
        const startIdx = day * 24;
        const endIdx = Math.min((day + 1) * 24, weatherData.hourly.temperature_2m.length);
        if (startIdx < weatherData.hourly.time.length) {
          const dayLabel = new Date(weatherData.hourly.time[startIdx]).toLocaleDateString('ar-EG', {
            weekday: 'short',
            month: 'short',
            day: 'numeric'
          });
          const dayTemps = weatherData.hourly.temperature_2m.slice(startIdx, endIdx);
          const dayHumidity = weatherData.hourly.relativehumidity_2m?.slice(startIdx, endIdx) || [];
          const dayPm25 = airData.hourly?.pm2_5?.slice(startIdx, endIdx) || [];
          const dayPm10 = airData.hourly?.pm10?.slice(startIdx, endIdx) || [];
          labels.push(dayLabel);
          temps.push(dayTemps.length ? (dayTemps.reduce((a, b) => a + b, 0) / dayTemps.length).toFixed(1) : '0');
          humidity.push(dayHumidity.length ? (dayHumidity.reduce((a, b) => a + b, 0) / dayHumidity.length).toFixed(0) : '0');
          pm25.push(dayPm25.length ? (dayPm25.reduce((a, b) => a + b, 0) / dayPm25.length).toFixed(1) : '0');
          pm10.push(dayPm10.length ? (dayPm10.reduce((a, b) => a + b, 0) / dayPm10.length).toFixed(1) : '0');
        }
      }
      const result = { labels, temps, humidity, pm25, pm10 };
      setCachedData(cacheKey, result);
      return result;
    }
  } catch (err) {
    console.error('Error fetching forecast:', err);
  }
  return null;
}
async function showForecast(lat, lng) {
  const forecast = await fetchForecast(lat, lng);
  const ctx = document.getElementById("forecastChart").getContext("2d");
  if (forecastChart) {
    forecastChart.destroy();
  }
  if (!forecast) {
    document.getElementById('forecastDashboard').innerHTML =
      '<div class="error-message">❌ خطأ في جلب بيانات التنبؤ. يرجى المحاولة مرة أخرى.</div>';
    return;
  }
  const pmColors = forecast.pm25.map(v => {
    const val = Number(v);
    if (val < 12) return "rgba(34, 197, 94, 0.8)";
    if (val < 35) return "rgba(245, 158, 11, 0.8)";
    if (val < 55) return "rgba(239, 68, 68, 0.8)";
    return "rgba(139, 0, 0, 0.8)";
  });
  forecastChart = new Chart(ctx, {
    type: "line",
    data: {
      labels: forecast.labels,
      datasets: [
        {
          label: "🌡 درجة الحرارة (°م)",
          data: forecast.temps,
          borderColor: "rgba(239, 68, 68, 1)",
          backgroundColor: "rgba(239, 68, 68, 0.1)",
          tension: 0.4,
          fill: true,
          yAxisID: 'y'
        },
        {
          label: "💧 الرطوبة (%)",
          data: forecast.humidity,
          borderColor: "rgba(59, 130, 246, 1)",
          backgroundColor: "rgba(59, 130, 246, 0.1)",
          tension: 0.4,
          fill: true,
          yAxisID: 'y'
        },
        {
          label: "💨 PM2.5 (µg/m³)",
          data: forecast.pm25,
          borderColor: "rgba(245, 158, 11, 1)",
          backgroundColor: pmColors,
          tension: 0.4,
          yAxisID: 'y1'
        }
      ]
    },
    options: {
      responsive: true,
      interaction: {
        mode: 'index',
        intersect: false,
      },
      plugins: {
        legend: {
          position: "bottom",
          labels: {
            usePointStyle: true,
            padding: 15,
            font: {
              size: 12
            }
          }
        },
        tooltip: {
          backgroundColor: 'rgba(0, 0, 0, 0.8)',
          titleColor: 'white',
          bodyColor: 'white',
          cornerRadius: 8,
          callbacks: {
            label: function(context) {
              let label = context.dataset.label || '';
              if (label) label += ': ';
              if (context.dataset.label.includes('PM2.5')) {
                const value = Number(context.parsed.y);
                let status = 'جيد ✅';
                if (value >= 55) status = 'خطير ❌';
                else if (value >= 35) status = 'سيء ⚠';
                else if (value >= 12) status = 'متوسط ⚠';
                label += `${context.parsed.y} (${status})`;
              } else {
                label += context.parsed.y;
              }
              return label;
            }
          }
        }
      },
      scales: {
        x: {
          display: true,
          title: {
            display: true,
            text: 'الأيام القادمة',
            font: {
              size: 14,
              weight: 'bold'
            }
          },
          grid: {
            color: 'rgba(0, 0, 0, 0.1)'
          }
        },
        y: {
          type: 'linear',
          display: true,
          position: 'right',
          title: {
            display: true,
            text: 'درجة الحرارة (°م) / الرطوبة (%)',
            font: {
              size: 12
            }
          },
          grid: {
            color: 'rgba(0, 0, 0, 0.1)'
          }
        },
        y1: {
          type: 'linear',
          display: true,
          position: 'left',
          title: {
            display: true,
            text: 'PM2.5 (µg/m³)',
            font: {
              size: 12
            }
          },
          grid: {
            drawOnChartArea: false,
          },
        }
      }
    }
  });
}
// ============================================================
// Map Click Handler
// ============================================================
async function handleMapClick(lat, lng) {
  if (isAnalyzing) return;
  lastClickedLatLng = { lat, lng };
  isAnalyzing = true;
  if (!isPanelVisible) {
    infoPanelEl.classList.remove('hidden');
    isPanelVisible = true;
    document.getElementById('togglePanelBtn').textContent = '🎛 إخفاء القائمة';
  }
  dataContentEl.innerHTML = `
    <div style="text-align: center; padding: 20px;">
      <div class="loading-spinner"></div>
      <div style="margin-top: 12px;" class="small">⏳ جاري تحليل البيانات البيئية والتنبؤات المتقدمة...</div>
      <div style="margin-top: 8px;" class="small">قد يستغرق هذا بضع ثوان</div>
    </div>
  `;
  try {
    const [aqi, weather, services, envData] = await Promise.all([
      fetchAirQuality(lat, lng),
      fetchWeather(lat, lng),
      fetchSocialServices(lat, lng),
      fetchEnvironmentalData(lat, lng)
    ]);
    const livabilityDetails = calculateLivabilityScore(aqi, weather, envData, services);
    const urbanExpansionDetails = calculateUrbanExpansionSuitability(envData, services, weather);
    const servicePotential = calculateServiceDevelopmentPotential(services, envData);
    const currentData = { lat, lng, aqi, weather, services, envData };
    const predictions = generatePredictions(currentData);
    const analysis = {
      livability: livabilityDetails,
      urbanExpansion: urbanExpansionDetails,
      servicePotential
    };
    const recommendations = generateRecommendations(analysis, predictions, currentData);
    latestFetchedData = {
      lat,
      lng,
      aqi,
      weather,
      services,
      envData,
      analysis,
      predictions,
      recommendations
    };
    // Clear existing markers
    serviceMarkers.forEach(marker => marker.remove());
    serviceMarkers = [];
    // Add service markers
    const categoryColors = {
      'صحة': '#ef4444',
      'تعليم': '#3b82f6',
      'طعام': '#f59e0b',
      'خدمات': '#8b5cf6',
      'مواصلات': '#10b981',
      'بنية تحتية': '#6b7280',
      'استخدام أراضي': '#84cc16',
      'تسوق': '#ec4899',
      'ترفيه': '#14b8a6',
      'عام': '#6b7280'
    };
    const servicesByCategory = {};
    services.forEach(s => {
      if (!servicesByCategory[s.category]) servicesByCategory[s.category] = [];
      servicesByCategory[s.category].push(s);
    });
    services.slice(0, 30).forEach(s => {
      try {
        const color = categoryColors[s.category] || '#6b7280';
        const markerEl = document.createElement('div');
        markerEl.className = 'custom-marker';
        markerEl.style.background = color;
        markerEl.textContent = '📍';
        const marker = new maplibregl.Marker({
          element: markerEl
        })
        .setLngLat([s.lng, s.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 25 })
            .setHTML(`
              <div style="padding: 12px; min-width: 200px;">
                <h4 style="margin: 0 0 8px 0; color: ${color};">${s.name}</h4>
                <div><strong>النوع:</strong> ${s.type}</div>
                <div><strong>الفئة:</strong> ${s.category}</div>
              </div>
            `)
        )
        .addTo(map);
        serviceMarkers.push(marker);
      } catch (e) {
        console.warn('Marker error:', e, s);
      }
    });
    const livabilityStatus = getScoreStatus(livabilityDetails.final);
    const expansionStatus = getScoreStatus(urbanExpansionDetails.final);
    const aqiStatus = getScoreStatus(aqi?.aqi ? Math.max(0, 100 - (aqi.aqi / 2)) : 50);
    const dataSourceInfo = `
      <div style="background: #e0f2fe; padding: 12px; border-radius: 8px; margin: 16px 0; border-right: 4px solid #0ea5e9;">
        <h4 style="margin: 0 0 8px 0; color: #0c4a6e;">📡 مصادر البيانات المستخدمة:</h4>
        <ul style="margin: 4px 0; padding-right: 20px; font-size: 13px; color: #0c4a6e;">
          <li><strong>جودة الهواء:</strong> ${aqi?.source || 'غير متوفر'}</li>
          <li><strong>الطقس:</strong> ${weather?.source || 'غير متوفر'}</li>
          <li><strong>الخدمات:</strong> OpenStreetMap (${services.length} مرفق حقيقي)</li>
          <li><strong>البيانات البيئية:</strong> ${envData?.source || 'غير متوفر'}</li>
        </ul>
      </div>
    `;
    const profile = getProfile();
    const risks = getHealthRisks(aqi?.aqi || 0, profile);
    const mortality = getMortalityStats(aqi?.aqi || 0);
    const html = `
      ${dataSourceInfo}
      <div class="prediction-card">
        <div class="prediction-title">🎯 التقييم الشامل للمنطقة</div>
        <div class="analysis-grid">
          <div class="analysis-card">
            <h4>مؤشر الصالحية للعيش</h4>
            <div class="analysis-value" style="color: ${livabilityStatus.cls === 'excellent' ? '#00b09b' : livabilityStatus.cls === 'good' ? '#22c55e' : livabilityStatus.cls === 'moderate' ? '#f59e0b' : '#ef4444'}">
              ${livabilityDetails.final}%
            </div>
            <span class="badge ${livabilityStatus.cls}">${livabilityStatus.text}</span>
          </div>
          <div class="analysis-card">
            <h4>إمكانية التوسع العمراني</h4>
            <div class="analysis-value" style="color: ${expansionStatus.cls === 'excellent' ? '#00b09b' : expansionStatus.cls === 'good' ? '#22c55e' : expansionStatus.cls === 'moderate' ? '#f59e0b' : '#ef4444'}">
              ${urbanExpansionDetails.final}%
            </div>
            <span class="badge ${expansionStatus.cls}">${expansionStatus.text}</span>
          </div>
        </div>
      </div>
      <details>
        <summary>📐 كيف تم حساب صالحية العيش؟</summary>
        <div class="section-content">
          <div class="calculation-details">
            <h4>📊 طريقة الحساب:</h4>
            <p style="font-size: 13px; margin: 8px 0; color: #0c4a6e;">
              ${livabilityDetails.calculation}
            </p>
            <h4 style="margin-top: 16px;">🔍 تفاصيل العوامل:</h4>
            <ul style="margin: 8px 0; padding-right: 20px;">
              ${livabilityDetails.factors.map(f => `<li>${f}</li>`).join('')}
            </ul>
            ${livabilityDetails.penalties.length > 0 ? `
              <h4 style="margin-top: 12px;">❌ العقوبات المطبقة:</h4>
              <ul style="margin: 4px 0; padding-right: 20px;">
                ${livabilityDetails.penalties.map(p => `<li>${p.reason}: -${p.value} نقطة</li>`).join('')}
              </ul>
            ` : ''}
            ${livabilityDetails.bonuses.length > 0 ? `
              <h4 style="margin-top: 12px;">✅ المكافآت المطبقة:</h4>
              <ul style="margin: 4px 0; padding-right: 20px;">
                ${livabilityDetails.bonuses.map(b => `<li>${b.reason}: +${b.value} نقطة</li>`).join('')}
              </ul>
            ` : ''}
          </div>
        </div>
      </details>
      <details>
        <summary>📐 كيف تم حساب إمكانية التوسع العمراني؟</summary>
        <div class="section-content">
          <div class="calculation-details">
            <h4>📊 طريقة الحساب:</h4>
            <p style="font-size: 13px; margin: 8px 0; color: #0c4a6e;">
              النتيجة تبدأ من 50 نقطة أساسية، ثم يتم إضافة أو خصم النقاط بناءً على عوامل متعددة
            </p>
            <h4 style="margin-top: 16px;">🔍 تفاصيل العوامل:</h4>
            <ul style="margin: 8px 0; padding-right: 20px;">
              ${urbanExpansionDetails.factors.map(f => `<li>${f}</li>`).join('')}
            </ul>
            <p style="font-size: 13px; margin-top: 12px; color: #0c4a6e;">
              <strong>${urbanExpansionDetails.calculation}</strong>
            </p>
          </div>
        </div>
      </details>
      <div class="prediction-card">
        <div class="prediction-title">🔮 التنبؤات والاتجاهات المستقبلية</div>
        <div class="data-row">
          <div class="data-label">🌡 اتجاه درجة الحرارة:</div>
          <div class="data-value">
            <span class="${predictions.temperatureTrend.cls}">
              ${predictions.temperatureTrend.symbol} ${predictions.temperatureTrend.text}
              ${predictions.temperatureTrend.change !== 0 ? ` (${predictions.temperatureTrend.change > 0 ? '+' : ''}${predictions.temperatureTrend.change}%)` : ''}
            </span>
          </div>
        </div>
        <div class="data-row">
          <div class="data-label">🌫 اتجاه جودة الهواء:</div>
          <div class="data-value">
            <span class="${predictions.pollutionTrend.cls}">
              ${predictions.pollutionTrend.symbol} ${predictions.pollutionTrend.text}
              ${predictions.pollutionTrend.change !== 0 ? ` (${predictions.pollutionTrend.change > 0 ? '+' : ''}${predictions.pollutionTrend.change}%)` : ''}
            </span>
          </div>
        </div>
      </div>
      <details open>
        <summary>🌍 البيانات البيئية الحالية</summary>
        <div class="section-content">
          <div class="data-row">
            <div class="data-label">🌫 مؤشر جودة الهواء (AQI):</div>
            <div class="data-value">
              <span class="badge ${aqiStatus.cls}">${aqi?.aqi ? Math.round(aqi.aqi) : '--'}</span>
              ${aqi?.source ? `<small>(${aqi.source})</small>` : ''}
            </div>
          </div>
          <div class="data-row">
            <div class="data-label">🌫 الجسيمات الدقيقة PM2.5:</div>
            <div class="data-value">${aqi?.pm25 !== null ? Number(aqi.pm25).toFixed(1) + ' µg/m³' : '--'}</div>
          </div>
          <div class="data-row">
            <div class="data-label">🌫 الجسيمات PM10:</div>
            <div class="data-value">${aqi?.pm10 !== null ? Number(aqi.pm10).toFixed(1) + ' µg/m³' : '--'}</div>
          </div>
          <div class="data-row">
            <div class="data-label">🌡 درجة الحرارة:</div>
            <div class="data-value">${weather?.temp !== null ? weather.temp + '°م' : '--'}</div>
          </div>
          <div class="data-row">
            <div class="data-label">💧 الرطوبة النسبية:</div>
            <div class="data-value">${weather?.humidity !== null ? weather.humidity + '%' : '--'}</div>
          </div>
          <div class="data-row">
            <div class="data-label">💨 سرعة الرياح:</div>
            <div class="data-value">${weather?.windSpeed !== null ? weather.windSpeed + ' كم/س' : '--'}</div>
          </div>
          <div class="data-row">
            <div class="data-label">⛰ الارتفاع عن سطح البحر:</div>
            <div class="data-value">${envData.elevation !== null ? Math.round(envData.elevation) + ' متر' : '--'}</div>
          </div>
          <div class="data-row">
            <div class="data-label">🌿 مؤشر النباتات (NDVI):</div>
            <div class="data-value">${envData.ndvi !== null ? envData.ndvi.toFixed(3) : '--'}</div>
          </div>
          <div class="data-row">
            <div class="data-label">🌳 نسبة الغطاء النباتي:</div>
            <div class="data-value">${envData.vegetation !== null ? Math.round(envData.vegetation) + '%' : '--'}</div>
          </div>
          <div class="data-row">
            <div class="data-label">🏙 كثافة التطوير العمراني:</div>
            <div class="data-value">${envData.urbanDensity !== null ? Math.round(envData.urbanDensity) + '%' : '--'}</div>
          </div>
          <div class="data-row">
            <div class="data-label">💧 المسطحات المائية القريبة:</div>
            <div class="data-value">${envData.waterBodies !== null ? Math.round(envData.waterBodies) + '%' : '--'}</div>
          </div>
        </div>
      </details>
      <details>
        <summary>🏥 المخاطر الصحية المحتملة (بناءً على مستوى التلوث)</summary>
        <div class="section-content">
          ${risks}
        </div>
      </details>
      <details>
        <summary>📊 إحصائيات الوفيات العالمية المرتبطة بالتلوث (من WHO)</summary>
        <div class="section-content mortality-stats">
          <div class="data-row">
            <div class="data-label">إجمالي الوفيات السنوية بسبب التلوث:</div>
            <div class="data-value">8.1 مليون (2021)</div>
          </div>
          <div class="data-row">
            <div class="data-label">وفيات التلوث الخارجي:</div>
            <div class="data-value">4.5 مليون</div>
          </div>
          <div class="data-row">
            <div class="data-label">وفيات التلوث الداخلي:</div>
            <div class="data-value">2.3 مليون</div>
          </div>
          <div class="data-row">
            <div class="data-label">أثر المستوى الحالي (AQI ${aqi?.aqi || 'غير متاح'}):</div>
            <div class="data-value">${mortality}</div>
          </div>
          <div class="small">البيانات من منظمة الصحة العالمية (WHO): التلوث الجوي هو السبب الثاني للوفيات بعد ارتفاع ضغط الدم.</div>
        </div>
      </details>
      <details>
        <summary>🏗 تحليل إمكانيات تطوير الخدمات</summary>
        <div class="section-content">
          <div class="data-row">
            <div class="data-label">🏥 الرعاية الصحية:</div>
            <div class="data-value">
              <span class="badge ${getScoreStatus(servicePotential.healthcare).cls}">
                ${servicePotential.healthcare}%
              </span>
              ${getScoreStatus(servicePotential.healthcare).text}
            </div>
          </div>
          <div class="data-row">
            <div class="data-label">🎓 التعليم:</div>
            <div class="data-value">
              <span class="badge ${getScoreStatus(servicePotential.education).cls}">
                ${servicePotential.education}%
              </span>
              ${getScoreStatus(servicePotential.education).text}
            </div>
          </div>
          <div class="data-row">
            <div class="data-label">🏪 الخدمات التجارية:</div>
            <div class="data-value">
              <span class="badge ${getScoreStatus(servicePotential.commercial).cls}">
                ${servicePotential.commercial}%
              </span>
              ${getScoreStatus(servicePotential.commercial).text}
            </div>
          </div>
          <div class="data-row">
            <div class="data-label">🚌 المواصلات العامة:</div>
            <div class="data-value">
              <span class="badge ${getScoreStatus(servicePotential.transport).cls}">
                ${servicePotential.transport}%
              </span>
              ${getScoreStatus(servicePotential.transport).text}
            </div>
          </div>
          <div class="data-row">
            <div class="data-label">🎪 المرافق الترفيهية:</div>
            <div class="data-value">
              <span class="badge ${getScoreStatus(servicePotential.recreation).cls}">
                ${servicePotential.recreation}%
              </span>
              ${getScoreStatus(servicePotential.recreation).text}
            </div>
          </div>
          <div class="data-row">
            <div class="data-label">🏗 البنية التحتية:</div>
            <div class="data-value">
              <span class="badge ${getScoreStatus(servicePotential.infrastructure).cls}">
                ${servicePotential.infrastructure}%
              </span>
              ${getScoreStatus(servicePotential.infrastructure).text}
            </div>
          </div>
        </div>
      </details>
      <details>
        <summary>📍 الخدمات والمرافق المتاحة (${services.length} مرفق)</summary>
        <div class="section-content">
          ${Object.keys(servicesByCategory).length > 0 ?
            Object.entries(servicesByCategory).map(([category, categoryServices]) => `
              <div style="margin-bottom: 12px;">
                <h4 style="margin: 8px 0 4px 0; color: ${categoryColors[category] || '#6b7280'}; font-size: 14px;">
                  ${category} (${categoryServices.length})
                </h4>
                ${categoryServices.slice(0, 5).map(s =>
                  `<div class="service-item" style="border-right-color: ${categoryColors[category] || '#6b7280'}">
                    📍 ${s.name} — ${s.type}
                  </div>`
                ).join('')}
                ${categoryServices.length > 5 ?
                  `<div class="small" style="margin-right: 12px; color: #6b7280;">
                    ... و ${categoryServices.length - 5} مرفق آخر
                  </div>` : ''
                }
              </div>
            `).join('')
            : '<div class="service-item">لا توجد خدمات مسجلة في قاعدة البيانات</div>'
          }
        </div>
      </details>
      ${Object.keys(recommendations).some(key => recommendations[key].length > 0) ? `
      <div class="recommendations">
        <h3>💡 التوصيات والحلول الذكية</h3>
        ${recommendations.priority.length > 0 ? `
          <h4>🔥 أولويات عاجلة:</h4>
          <ul>${recommendations.priority.map(r => `<li><strong>${r}</strong></li>`).join('')}</ul>
        ` : ''}
        ${recommendations.environmental.length > 0 ? `
          <h4>🌱 توصيات بيئية:</h4>
          <ul>${recommendations.environmental.map(r => `<li>${r}</li>`).join('')}</ul>
        ` : ''}
        ${recommendations.urban.length > 0 ? `
          <h4>🏗 توصيات عمرانية:</h4>
          <ul>${recommendations.urban.map(r => `<li>${r}</li>`).join('')}</ul>
        ` : ''}
        ${recommendations.health.length > 0 ? `
          <h4>🏥 توصيات صحية:</h4>
          <ul>${recommendations.health.map(r => `<li>${r}</li>`).join('')}</ul>
        ` : ''}
        ${recommendations.services.length > 0 ? `
          <h4>🛠 فرص تطوير الخدمات:</h4>
          <ul>${recommendations.services.map(r => `<li>${r}</li>`).join('')}</ul>
        ` : ''}
      </div>
      ` : ''}
      <div class="timestamp">
        📍 الإحداثيات: ${lat.toFixed(5)}, ${lng.toFixed(5)}<br>
        📊 تاريخ التحليل: ${new Date().toLocaleString('ar-EG')}<br>
        🔬 نوع التحليل: شامل متقدم v3.5 (MapLibre + Real Data + Detailed Calculations)
      </div>
    `;
    dataContentEl.innerHTML = html;
    if (currentPopup) {
      currentPopup.remove();
    }
    currentPopup = new maplibregl.Popup({
      closeOnClick: false,
      maxWidth: '300px'
    })
    .setLngLat([lng, lat])
    .setHTML(`
      <div style="min-width: 250px; padding: 8px; font-family: 'Segoe UI', Tahoma, Arial, sans-serif;">
        <h4 style="margin: 8px 0; color: #1f2937; text-align: center;">🎯 تقييم المنطقة</h4>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 12px 0;">
          <div style="text-align: center; padding: 8px; background: #f8fafc; border-radius: 6px;">
            <div style="font-size: 12px; color: #6b7280;">صالحة للعيش</div>
            <div style="font-size: 18px; font-weight: bold; color: ${livabilityStatus.cls === 'excellent' ? '#00b09b' : livabilityStatus.cls === 'good' ? '#22c55e' : livabilityStatus.cls === 'moderate' ? '#f59e0b' : '#ef4444'}">
              ${livabilityDetails.final}%
            </div>
            <div style="font-size: 11px; color: #6b7280;">${livabilityStatus.text}</div>
          </div>
          <div style="text-align: center; padding: 8px; background: #f8fafc; border-radius: 6px;">
            <div style="font-size: 12px; color: #6b7280;">مناسبة للتوسع</div>
            <div style="font-size: 18px; font-weight: bold; color: ${expansionStatus.cls === 'excellent' ? '#00b09b' : expansionStatus.cls === 'good' ? '#22c55e' : expansionStatus.cls === 'moderate' ? '#f59e0b' : '#ef4444'}">
              ${urbanExpansionDetails.final}%
            </div>
            <div style="font-size: 11px; color: #6b7280;">${expansionStatus.text}</div>
          </div>
        </div>
        <div style="border-top: 1px solid #e5e7eb; padding-top: 8px; margin-top: 8px;">
          <div style="display: flex; justify-content: space-between; margin: 4px 0; font-size: 13px;">
            <span>🌫 جودة الهواء:</span>
            <span style="font-weight: bold;">${aqi?.aqi ? Math.round(aqi.aqi) : '--'}</span>
          </div>
          <div style="display: flex; justify-content: space-between; margin: 4px 0; font-size: 13px;">
            <span>🌡 الحرارة:</span>
            <span style="font-weight: bold;">${weather?.temp || '--'}°م</span>
          </div>
          <div style="display: flex; justify-content: space-between; margin: 4px 0; font-size: 13px;">
            <span>🏢 الخدمات:</span>
            <span style="font-weight: bold;">${services.length} مرفق</span>
          </div>
        </div>
      </div>
    `)
    .addTo(map);
    await showForecast(lat, lng);
  } catch (error) {
    console.error('Analysis error:', error);
    dataContentEl.innerHTML = `
      <div class="error-message">
        خطأ في التحليل: ${error.message}
      </div>
    `;
  } finally {
    isAnalyzing = false;
  }
}
// ============================================================
// Search Function
// ============================================================
async function searchLocation(query) {
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=1`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Environmental-Analysis-Map/1.0'
      }
    });
    if (res.ok) {
      const data = await res.json();
      if (data.length > 0) {
        const location = data[0];
        const lat = parseFloat(location.lat);
        const lng = parseFloat(location.lon);
        map.flyTo({
          center: [lng, lat],
          zoom: 12,
          duration: 2000
        });
        setTimeout(() => {
          handleMapClick(lat, lng);
        }, 2500);
        return true;
      }
    }
  } catch (e) {
    console.error('Search error:', e);
  }
  return false;
}
// ============================================================
// Initialize Map and Event Listeners
// ============================================================
function initializeMap() {
  map = new maplibregl.Map({
    container: 'map',
    style: {
      version: 8,
      sources: {
        'osm': {
          type: 'raster',
          tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
          tileSize: 256,
          attribution: '© OpenStreetMap contributors'
        }
      },
      layers: [{
        id: 'osm',
        type: 'raster',
        source: 'osm',
        minzoom: 0,
        maxzoom: 19
      }]
    },
    center: [MAP_START.lng, MAP_START.lat],
    zoom: MAP_START.zoom,
    pitch: 0,
    bearing: 0,
    maxZoom: 22,
    minZoom: 1
  });
  map.addControl(new maplibregl.NavigationControl({
    visualizePitch: true
  }), 'bottom-left');
  map.addControl(new maplibregl.ScaleControl(), 'bottom-right');
  map.on('mousemove', function(e) {
    updateHUDCoords(e.lngLat.lat, e.lngLat.lng);
  });
  map.on('click', async function(e) {
    await handleMapClick(e.lngLat.lat, e.lngLat.lng);
  });
}
function initializeEventListeners() {
  // Update time
  setInterval(updateLocalTime, 1000);
  updateLocalTime();
  // Toggle panel
  document.getElementById('togglePanelBtn').addEventListener('click', function() {
    isPanelVisible = !isPanelVisible;
    if (isPanelVisible) {
      infoPanelEl.classList.remove('hidden');
      this.textContent = '🎛 إخفاء القائمة';
    } else {
      infoPanelEl.classList.add('hidden');
      this.textContent = '🎛 إظهار القائمة';
    }
  });
  // 3D toggle
  document.getElementById('dimensionToggle').addEventListener('click', function() {
    is3DMode = !is3DMode;
    if (is3DMode) {
      map.easeTo({
        pitch: 60,
        bearing: -20,
        duration: 1500
      });
      this.textContent = '🗺 وضع 2D';
      this.style.background = 'linear-gradient(135deg, #f59e0b, #d97706)';
    } else {
      map.easeTo({
        pitch: 0,
        bearing: 0,
        duration: 1500
      });
      this.textContent = '🌐 وضع 3D';
      this.style.background = 'linear-gradient(135deg, #10b981, #059669)';
    }
  });
  // Get location
  document.getElementById('getLocationBtn').addEventListener('click', function() {
    if (!navigator.geolocation) {
      alert('المتصفح الخاص بك لا يدعم تحديد الموقع الجغرافي');
      return;
    }
    const btn = this;
    btn.textContent = '⏳ جاري تحديد الموقع...';
    btn.disabled = true;
    navigator.geolocation.getCurrentPosition(
      function(position) {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        map.flyTo({
          center: [lng, lat],
          zoom: 13,
          duration: 2000
        });
        setTimeout(() => {
          handleMapClick(lat, lng);
        }, 2500);
        btn.textContent = '✅ تم التحديد';
        setTimeout(() => {
          btn.textContent = '📍 تحليل موقعي الحالي';
          btn.disabled = false;
        }, 2000);
      },
      function(error) {
        console.error('Geolocation error:', error);
        alert('حدث خطأ في تحديد الموقع. يرجى التأكد من منح التطبيق صلاحية الوصول للموقع.');
        btn.textContent = '📍 تحليل موقعي الحالي';
        btn.disabled = false;
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0
      }
    );
  });
  // Layer controls
  document.querySelectorAll('.layer-btn').forEach(btn => {
    btn.addEventListener('click', function() {
      const layerType = this.dataset.layer;
      const isActive = this.classList.contains('active');
      document.querySelectorAll('.layer-btn').forEach(b => b.classList.remove('active'));
      if (activeOverlayLayer && map.getLayer(activeOverlayLayer)) {
        map.removeLayer(activeOverlayLayer);
        map.removeSource(activeOverlayLayer);
        activeOverlayLayer = null;
      }
      if (layerType === 'satellite') {
        if (!isActive) {
          if (map.getLayer('osm')) {
            map.removeLayer('osm');
          }
          if (!map.getSource('satellite')) {
            map.addSource('satellite', {
              type: 'raster',
              tiles: [
                'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
                'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}'
              ],
              tileSize: 256,
              maxzoom: 22,
              attribution: '© Esri, Maxar, Earthstar Geographics'
            });
          }
          map.addLayer({
            id: 'satellite',
            type: 'raster',
            source: 'satellite',
            paint: {
              'raster-opacity': 1
            }
          }, map.getLayer('osm') ? 'osm' : undefined);
          this.classList.add('active');
          activeLayerEl.textContent = '🛰 صور القمر الصناعي';
          baseLayerType = 'satellite';
        } else {
          if (map.getLayer('satellite')) {
            map.removeLayer('satellite');
          }
          if (!map.getLayer('osm')) {
            map.addLayer({
              id: 'osm',
              type: 'raster',
              source: 'osm',
              minzoom: 0,
              maxzoom: 19
            });
          }
          activeLayerEl.textContent = '🗺 الطبقة الأساسية';
          baseLayerType = 'osm';
        }
        return;
      }
      if (!isActive) {
        this.classList.add('active');
        let layerName = '';
        switch(layerType) {
          case 'ndvi':
            layerName = 'ndvi-layer';
            // ✅ التعديل هنا: استخدام تاريخ ثابت وامتداد jpeg
            const fixedDate = '2025-09-29'; // تاريخ معروف أن NDVI متاح فيه
            map.addSource(layerName, {
              type: 'raster',
              tiles: [
                `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_NDVI_8Day/default/${fixedDate}/GoogleMapsCompatible_Level7/{z}/{y}/{x}.jpeg`
              ],
              tileSize: 256,
              maxzoom: 7,
              attribution: '© NASA EOSDIS | MODIS Terra NDVI'
            });
            map.addLayer({
              id: layerName,
              type: 'raster',
              source: layerName,
              paint: {
                'raster-opacity': 0.65
              }
            });
            activeOverlayLayer = layerName;
            activeLayerEl.textContent = '🌿 طبقة النباتات (NASA MODIS)';
            break;
          case 'lst':
            layerName = 'lst-layer';
            const lstDate = new Date();
            lstDate.setDate(lstDate.getDate() - 1);
            const lstYear = lstDate.getFullYear();
            const lstMonth = String(lstDate.getMonth() + 1).padStart(2, '0');
            const lstDay = String(lstDate.getDate()).padStart(2, '0');
            const lstDateStr = `${lstYear}-${lstMonth}-${lstDay}`;
            map.addSource(layerName, {
              type: 'raster',
              tiles: [
                `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_Land_Surface_Temp_Day/default/${lstDateStr}/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png`
              ],
              tileSize: 256,
              maxzoom: 7
            });
            map.addLayer({
              id: layerName,
              type: 'raster',
              source: layerName,
              paint: {
                'raster-opacity': 0.7
              }
            });
            activeOverlayLayer = layerName;
            activeLayerEl.textContent = '🌡 طبقة الحرارة السطحية (NASA MODIS)';
            break;
        }
      } else {
        activeLayerEl.textContent = baseLayerType === 'satellite' ? '🛰 صور القمر الصناعي' : '🗺 الطبقة الأساسية';
      }
    });
  });
  // ============================================================
  // تفعيل طبقة النباتات (NDVI) مباشرة عند النقر على الزر
  // ============================================================
  const layerMenu = document.getElementById('activeLayer');
  if (layerMenu) {
    layerMenu.addEventListener('click', () => {
      // إزالة الطبقة النشطة إن وُجدت
      if (activeOverlayLayer && map.getLayer(activeOverlayLayer)) {
        map.removeLayer(activeOverlayLayer);
        map.removeSource(activeOverlayLayer);
        activeOverlayLayer = null;
      }

      // إضافة طبقة NDVI فقط
      const layerName = 'ndvi-layer';
      const fixedDate = '2025-09-29'; // تاريخ معروف أن NDVI متاح فيه

      map.addSource(layerName, {
        type: 'raster',
        tiles: [
          `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_NDVI_8Day/default/${fixedDate}/GoogleMapsCompatible_Level7/{z}/{y}/{x}.jpeg`
        ],
        tileSize: 256,
        maxzoom: 7,
        attribution: '© NASA EOSDIS | MODIS Terra NDVI'
      });

      map.addLayer({
        id: layerName,
        type: 'raster',
        source: layerName,
        paint: {
          'raster-opacity': 0.7
        }
      });

      activeOverlayLayer = layerName;
      activeLayerEl.textContent = '🌿 طبقة النباتات (NASA MODIS)';
    });
  }
  // Clear markers
  document.getElementById('clearMarkersBtn').addEventListener('click', () => {
    serviceMarkers.forEach(m => m.remove());
    serviceMarkers = [];
    if (currentPopup) {
      currentPopup.remove();
      currentPopup = null;
    }
    const btn = document.getElementById('clearMarkersBtn');
    btn.style.background = 'linear-gradient(135deg, #22c55e, #16a085)';
    btn.textContent = '✅ تم الإزالة';
    setTimeout(() => {
      btn.style.background = 'linear-gradient(135deg, #0ea5e9, #0284c7)';
      btn.textContent = '🧹 إزالة العلامات';
    }, 2000);
  });
  // Download report
  document.getElementById('downloadBtn').addEventListener('click', () => {
    if (!latestFetchedData) {
      alert('لم يتم إجراء أي تحليل بعد. انقر على الخريطة أولاً لإجراء تحليل شامل.');
      return;
    }
    const reportData = {
      ...latestFetchedData,
      generatedAt: new Date().toISOString(),
      reportType: "تقرير تحليل بيئي شامل متقدم",
      version: "3.5 - MapLibre with Real Data + Detailed Calculations",
      summary: {
        location: `${latestFetchedData.lat.toFixed(5)}, ${latestFetchedData.lng.toFixed(5)}`,
        livabilityScore: latestFetchedData.analysis.livability.final,
        urbanExpansionScore: latestFetchedData.analysis.urbanExpansion.final,
        servicesCount: latestFetchedData.services.length,
        calculationDetails: {
          livability: latestFetchedData.analysis.livability,
          urbanExpansion: latestFetchedData.analysis.urbanExpansion
        }
      }
    };
    const blob = new Blob([JSON.stringify(reportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `environmental-analysis-${new Date().toISOString().slice(0,19).replace(/:/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    const btn = document.getElementById('downloadBtn');
    btn.style.background = 'linear-gradient(135deg, #22c55e, #16a085)';
    btn.style.color = 'white';
    btn.textContent = '✅ تم التحميل';
    setTimeout(() => {
      btn.style.background = 'linear-gradient(135deg, #f8fafc, #e2e8f0)';
      btn.style.color = '#475569';
      btn.textContent = '📊 تحميل التقرير';
    }, 3000);
  });
  // Forecast button - Opens advanced forecast modal
  document.getElementById('forecastBtn').addEventListener('click', async () => {
    if (!lastClickedLatLng) {
      alert("اختر نقطة على الخريطة أولاً لعرض التنبؤات المتقدمة.");
      return;
    }
    const { lat, lng } = lastClickedLatLng;
    const btn = document.getElementById('forecastBtn');
    btn.textContent = '⏳ جاري التحميل...';
    btn.disabled = true;
    try {
      const forecastData = await fetchAdvancedForecast(lat, lng);
      if (forecastData) {
        showAdvancedForecastModal(forecastData);
      } else {
        alert('فشل تحميل بيانات التنبؤات. يرجى المحاولة مرة أخرى.');
      }
    } catch (error) {
      console.error('Error loading forecast:', error);
      alert('حدث خطأ أثناء تحميل التنبؤات.');
    } finally {
      btn.textContent = '🔮 تحديث التنبؤات';
      btn.disabled = false;
    }
  });
  // Close forecast modal
  document.getElementById('closeForecastModal').addEventListener('click', () => {
    advancedForecastModal.classList.remove('active');
  });
  // Forecast tabs
  document.querySelectorAll('.forecast-tab').forEach(tab => {
    tab.addEventListener('click', function() {
      showForecastTab(this.dataset.tab);
    });
  });
  // Analyze button
  document.getElementById('analyzeBtn').addEventListener('click', async () => {
    if (!lastClickedLatLng) {
      alert("اختر نقطة على الخريطة أولاً لإجراء التحليل المتقدم.");
      return;
    }
    await handleMapClick(lastClickedLatLng.lat, lastClickedLatLng.lng);
  });
  // Search
  document.getElementById('searchBtn').addEventListener('click', async () => {
    const query = document.getElementById('searchInput').value.trim();
    if (!query) {
      alert('الرجاء إدخال اسم مكان للبحث');
      return;
    }
    const btn = document.getElementById('searchBtn');
    btn.textContent = '🔍 جاري البحث...';
    btn.disabled = true;
    const success = await searchLocation(query);
    if (!success) {
      alert('لم يتم العثور على المكان. جرب اسم مكان آخر.');
    }
    btn.textContent = 'بحث';
    btn.disabled = false;
  });
  document.getElementById('searchInput').addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      document.getElementById('searchBtn').click();
    }
  });
  // Profile save
  document.getElementById('saveProfileBtn').addEventListener('click', () => {
    const profile = {
      hasAsthma: document.getElementById('hasAsthma').checked,
      hasHeart: document.getElementById('hasHeart').checked,
      hasChildren: document.getElementById('hasChildren').checked
    };
    saveProfile(profile);
    alert('تم حفظ الإعدادات الشخصية!');
  });
  // Load profile
  const profile = getProfile();
  document.getElementById('hasAsthma').checked = profile.hasAsthma || false;
  document.getElementById('hasHeart').checked = profile.hasHeart || false;
  document.getElementById('hasChildren').checked = profile.hasChildren || false;
}
// ============================================================
// Initialize Application
// ============================================================
document.addEventListener('DOMContentLoaded', function() {
  initializeMap();
  initializeEventListeners();
  console.log('🌍 النظام البيئي المتقدم v3.5 جاهز!');
  console.log('✨ ميزات جديدة:');
  console.log(' • لوحة التنبؤات المتقدمة مع رسوم بيانية تفاعلية');
  console.log(' • تنبؤات ساعية (48 ساعة) ويومية (7 أيام)');
  console.log(' • تحليل شامل لجودة الهواء والطقس');
  console.log(' • بيانات حقيقية من Open-Meteo API');
});