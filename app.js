(() => {
      const STORAGE_KEY = 'es_tx8e_app_state_v1';

      const defaultState = {
        location: { name: '東京', lat: 35.6762, lon: 139.6503 },
        dryCountSinceClean: 0,
        lastWashAt: null,
        maint: {
          exhaust: { lastAt: null },
          intake: { lastAt: null },
          lint: { lastAt: null },
          clean: { lastAt: null }
        },
        detergent: [
          { level: 1, wash: '例: 0.4杯 / 1プッシュ', soft: '例: 10mL' },
          { level: 2, wash: '例: 0.6杯 / 2プッシュ', soft: '例: 15mL' },
          { level: 3, wash: '例: 0.8杯 / 3プッシュ', soft: '例: 20mL' },
          { level: 4, wash: '例: 1.0杯 / 4プッシュ', soft: '例: 30mL' }
        ]
      };

      const WEATHER_CACHE_KEY = 'es_tx8e_weather_cache_v1';
      const cloneDefault = () => JSON.parse(JSON.stringify(defaultState));
      const numOr = (v, dflt) => (typeof v === 'number' && Number.isFinite(v)) ? v : dflt;

      const loadState = () => {
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (!raw) return cloneDefault();
          const parsed = JSON.parse(raw);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return cloneDefault();
          const loc = (parsed.location && typeof parsed.location === 'object') ? parsed.location : {};
          const lat = numOr(loc.lat, defaultState.location.lat);
          const lon = numOr(loc.lon, defaultState.location.lon);
          const maint = {};
          for (const key of Object.keys(defaultState.maint)) {
            const rec = (parsed.maint && typeof parsed.maint === 'object' && parsed.maint[key] && typeof parsed.maint[key] === 'object')
              ? parsed.maint[key] : {};
            maint[key] = {
              lastAt: (typeof rec.lastAt === 'string' && !Number.isNaN(Date.parse(rec.lastAt))) ? rec.lastAt : null,
              dryBase: Math.max(0, Math.floor(numOr(rec.dryBase, 0)))
            };
          }
          const detergent = (Array.isArray(parsed.detergent) && parsed.detergent.length === 4)
            ? parsed.detergent.map((row, i) => ({
                level: i + 1,
                wash: (row && typeof row.wash === 'string') ? row.wash : defaultState.detergent[i].wash,
                soft: (row && typeof row.soft === 'string') ? row.soft : defaultState.detergent[i].soft
              }))
            : cloneDefault().detergent;
          return {
            ...defaultState,
            ...parsed,
            location: {
              name: (typeof loc.name === 'string' && loc.name) ? loc.name : defaultState.location.name,
              lat: (lat >= -90 && lat <= 90) ? lat : defaultState.location.lat,
              lon: (lon >= -180 && lon <= 180) ? lon : defaultState.location.lon
            },
            dryCountSinceClean: Math.max(0, Math.floor(numOr(parsed.dryCountSinceClean, 0))),
            lastWashAt: (typeof parsed.lastWashAt === 'string') ? parsed.lastWashAt : null,
            maint,
            detergent
          };
        } catch (e) {
          return cloneDefault();
        }
      };

      let saveWarned = false;
      const saveState = () => {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch (e) {
          if (!saveWarned) {
            saveWarned = true;
            if (typeof showToast === 'function') showToast('保存できませんでした（端末の空き容量を確認してください）');
          }
        }
      };

      let state = loadState();
      let weatherData = null;
      let recommendedSceneId = 'std';

      const scenes = [
        {
          id: 'std', icon: '☀️', name: '標準（外干し）', tag: '普段着・約35分',
          cap: '最大 8.0kg', ledTime: '0:35', ledMode: '洗濯\n標準',
          lamps: ['std', 'm-wash'],
          buttons: ['power', 'start'],
          steps: [
            '「入」ボタンを押して電源を入れます。',
            '「標準」・「洗濯」が点灯しているのを確認し、「スタート」を押します。',
            '表示された水量・洗剤量目安に合わせて洗剤を入れます（柔軟剤は手前の投入口へ）。'
          ],
          note: '標準使用水量は83L（ふろ水利用時49L）、1回あたり電気・水道代目安は約23.9円です。'
        },
        {
          id: 'washdry', icon: '🌧', name: '洗〜乾', tag: '雨の日・約170分',
          cap: '最大 4.5kg', ledTime: '2:50', ledMode: '洗〜乾\n標準',
          lamps: ['std', 'm-wd'],
          buttons: ['power', 'mode', 'start'],
          steps: [
            '衣類を4.5kg以下（槽の半分強まで）に調整し、「入」を押します。',
            '「洗・乾 切換」を押して「洗〜乾」ランプを点灯させます。',
            '「スタート」を押し、洗剤量目安に合わせて洗剤を入れます。'
          ],
          note: 'ヒーター乾燥（排気タイプ）のため、乾燥容量は4.5kgまでです。運転前に排気・吸気フィルターのほこりをチェックしましょう。'
        },
        {
          id: '10min', icon: '⚡', name: '10分洗濯', tag: '急ぎ・軽い汚れ',
          cap: '軽い汚れ向け', ledTime: '0:10', ledMode: '洗濯\n10分',
          lamps: ['10min', 'm-wash', 'eco'],
          buttons: ['power', 'course', 'start'],
          steps: [
            '「入」ボタンを押します。',
            '「コース」ボタンを数回押し、「10分洗濯」に合わせます。',
            '「スタート」を押します（洗剤は少なめ推奨）。'
          ],
          note: '汗をかいたシャツや軽い汚れをサッと洗いたい時に便利です。'
        },
        {
          id: 'ouchi', icon: '🏠', name: 'おうち流', tag: '自分好み設定',
          cap: '最大 8.0kg', ledTime: '0:35', ledMode: '洗濯\nおうち流',
          lamps: ['ouchi', 'm-wash'],
          buttons: ['power', 'course', 'wash', 'rinse', 'spin', 'start'],
          steps: [
            '「入」を押し、「コース」で「おうち流」を選びます。',
            '必要に応じて「洗い」「すすぎ」「脱水」をお好みに変更します。',
            '部屋干し前に水分をしっかり飛ばしたい時は「脱水」を6分にするのがおすすめです。'
          ],
          note: 'おうち流の設定は次回の参考にできます。'
        },
        {
          id: 'pre', icon: '🧼', name: 'サッと予洗い', tag: '前処理コース',
          cap: '汚れ落ちUP', ledTime: '0:15', ledMode: '洗濯\n予洗い',
          lamps: ['pre', 'm-wash'],
          buttons: ['power', 'course', 'start'],
          steps: [
            '「入」を押し、「コース」で「サッと予洗い」を選びます。',
            '洗剤を入れずに予洗いしたい場合や、泥・食べこぼしを先に落としたい時に便利です。',
            '「スタート」を押します。'
          ],
          note: '予洗い後に続けて「標準」や「ガンコ汚れ」で本洗いすると効果的です。'
        },
        {
          id: 'blanket', icon: '🛏', name: '毛布', tag: '大物洗い',
          cap: '大物・毛布', ledTime: '0:50', ledMode: '洗濯\n毛布',
          lamps: ['blanket', 'm-wash'],
          buttons: ['power', 'course', 'start'],
          steps: [
            '毛布や布団カバーの洗濯表示を確認し、屏風だたみにして入れます。',
            '「入」を押し、「コース」で「毛布」を選びます。',
            '「スタート」を押します。'
          ],
          note: '乾燥機対応表示のある毛布以外は外干し・陰干ししてください。'
        },
        {
          id: 'ganko', icon: '💪', name: 'ガンコ汚れ', tag: '洗い技コース',
          cap: '皮脂・泥など', ledTime: '0:45', ledMode: '洗い技\nガンコ',
          lamps: ['m-wash'],
          buttons: ['power', 'tech', 'start'],
          steps: [
            '「入」ボタンを押します。',
            '右側の「洗い技コース」を押し、「ガンコ汚れ」ランプを点灯させます。',
            '「スタート」を押します。'
          ],
          note: '襟袖の皮脂汚れや靴下・スポーツウェアなどしっかり洗いたい衣類向けです。'
        },
        {
          id: 'oshare', icon: '🧶', name: 'おしゃれ着', tag: '洗い技コース',
          cap: 'ニット・デリケート', ledTime: '0:40', ledMode: '洗い技\nおしゃれ着',
          lamps: ['m-wash'],
          buttons: ['power', 'tech', 'start'],
          steps: [
            '衣類を裏返して洗濯ネットに入れ、「入」を押します。',
            '「洗い技コース」を押し、「おしゃれ着」を選びます。',
            'おしゃれ着用中性洗剤を入れて「スタート」を押します。'
          ],
          note: '縮みや型崩れを防ぐため、洗った後はすぐに取り出して陰干ししましょう。'
        },
        {
          id: 'wrinkle', icon: '👔', name: 'シワ抑え', tag: '洗い技コース',
          cap: 'シャツ・綿など', ledTime: '0:38', ledMode: '洗い技\nシワ抑え',
          lamps: ['m-wash'],
          buttons: ['power', 'tech', 'start'],
          steps: [
            'シャツやブラウスのボタンを留めて洗濯ネットに入れます。',
            '「入」を押し、「洗い技コース」で「シワ抑え」を選びます。',
            '「スタート」を押します。'
          ],
          note: '部屋干し・外干しどちらでもアイロンがけの手間を減らせます。'
        },
        {
          id: 'hanger_dry', icon: '🧥', name: 'ハンガー乾燥', tag: 'しわ防止乾燥',
          cap: '付属ハンガー', ledTime: '1:00', ledMode: 'ハンガー\n乾燥',
          lamps: ['m-dry'],
          buttons: ['power', 'hanger', 'dry', 'start'],
          steps: [
            '付属のハンガーに衣類を掛け、洗濯槽内のハンガー受けにセットして内ぶたを外します。',
            '「入」を押し、「ハンガー」ボタンで「乾燥」を選びます。',
            'デリケートな素材は「乾かす」を3秒長押しして「低温」に切り替え、「スタート」を押します。'
          ],
          note: '★重要：パネルの「乾かす」ボタンは3秒長押しすると「低温」モードに切り替わります。'
        },
        {
          id: 'hanger_deod', icon: '✨', name: 'ハンガー消臭', tag: '洗えない衣類',
          cap: 'スーツ・制服等', ledTime: '0:30', ledMode: 'ハンガー\n消臭',
          lamps: [],
          buttons: ['power', 'hanger', 'start'],
          steps: [
            '水洗いできないジャケット・スーツ・帽子などを付属ハンガーに掛けます。',
            '「入」を押し、「ハンガー」ボタンを押して「消臭」ランプを点灯させます。',
            '「スタート」を押します。'
          ],
          note: '雨や湿気でこもったニオイ対策に便利です。水は使いません。'
        },
        {
          id: 'tub_clean', icon: '🫧', name: '槽クリーン', tag: 'カビ・ニオイ対策',
          cap: '衣類は入れない', ledTime: '0:30', ledMode: '槽\nクリーン',
          lamps: [],
          buttons: ['power', 'clean', 'start'],
          steps: [
            '洗濯槽を空にして「入」ボタンを押します。',
            '右端の「槽クリーン」ボタンを押します。',
            '「スタート」を押して完了を待ちます。'
          ],
          note: '高湿度の日が続く時期や、乾燥を連続して使った後の定期ケアにおすすめです。'
        }
      ];

      const maintDefs = [
        { key: 'exhaust', name: '排気フィルター（上部）', cycleDays: 7, dryThreshold: 3, tip: '乾燥運転のたび、またはほこりが溜まる前にブラシ・掃除機で吸い取ってください。' },
        { key: 'intake', name: '吸気フィルター（上部右）', cycleDays: 14, dryThreshold: 5, tip: '目詰まりすると乾き残りの原因になります。水洗い後は完全に乾かして戻してください。' },
        { key: 'lint', name: '糸くずフィルター（槽内）', cycleDays: 14, dryThreshold: null, tip: 'UFエラー防止のため、糸くずやホコリを定期的に取り除いてください。' },
        { key: 'clean', name: '槽クリーン', cycleDays: 30, dryThreshold: null, tip: '黒カビやニオイを抑えるため、月1回程度を目安に実施します。' }
      ];

      const errorDefs = [
        {
          code: 'UF',
          title: '糸くずフィルターが目詰まりしています',
          steps: [
            '槽内の糸くずフィルターを取り外し、糸くずやゴミを取り除きます。',
            'フィルターを水洗いしてしっかり戻します（電源を切ると表示が消えます）。',
            '頻繁に出る場合は排水ホースや排水口の詰まり（E03参照）も確認してください。'
          ]
        },
        {
          code: 'フィルター',
          title: '吸気・排気（乾燥）フィルターの目詰まり',
          steps: [
            '乾燥運転中に表示された場合は「スタート/一時停止」で一時停止します。',
            '上部の「吸気フィルター」「排気フィルター」のほこりを掃除します。',
            '取り付け部分のほこりも乾いた布で拭き、正しく戻してから再スタートします。'
          ]
        },
        {
          code: 'E03',
          title: '排水異常（水が流れない）',
          steps: [
            '糸くずフィルターを掃除します。',
            '排水ホースが本体の脚や洗濯槽で押しつぶされていないか確認します。',
            '排水口にゴミや異物が詰まっていないか確認します。'
          ]
        },
        {
          code: 'E01',
          title: '給水異常（水が入らない）',
          steps: [
            '水道の蛇口がしっかり開いているか確認します。',
            '給水ホースが折れたり外れたりしていないか確認します。',
            '断水や給水口のゴミ詰まりがないか確認します。'
          ]
        },
        {
          code: 'E02',
          title: '脱水異常（ふた・衣類の片寄り）',
          steps: [
            'ふた・内ぶたがしっかり閉まっているか確認します。',
            '槽内の衣類が片寄っていないか手でほぐして平らに直します。',
            '本体が傾いた場所に置かれていないか確認します。'
          ]
        }
      ];

      const showToast = (msg) => {
        const el = document.getElementById('toast');
        if (!el) return;
        el.textContent = msg;
        el.classList.add('show');
        clearTimeout(showToast._t);
        showToast._t = setTimeout(() => el.classList.remove('show'), 2300);
      };

      const weatherEmoji = (code) => {
        if (code === 0) return '☀️';
        if ([1, 2].includes(code)) return '🌤';
        if (code === 3) return '☁️';
        if ([45, 48].includes(code)) return '🌫';
        if ([51, 53, 55, 56, 57].includes(code)) return '🌦';
        if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return '🌧';
        if ([71, 73, 75, 77, 85, 86].includes(code)) return '❄️';
        if ([95, 96, 99].includes(code)) return '⛈';
        return '🌤';
      };

      const weatherLabel = (code) => {
        if (code === 0) return '快晴';
        if ([1, 2].includes(code)) return '晴れ';
        if (code === 3) return 'くもり';
        if ([45, 48].includes(code)) return '霧';
        if ([51, 53, 55, 56, 57].includes(code)) return '霧雨';
        if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return '雨';
        if ([71, 73, 75, 77, 85, 86].includes(code)) return '雪';
        if ([95, 96, 99].includes(code)) return '雷雨';
        return '天気';
      };

      const calcLaundryScore = (precip, humidity, wind, temp = 18, isDay = 1) => {
        let score = 95;
        score -= Math.min(70, precip * 0.9);
        if (humidity > 60) score -= (humidity - 60) * 0.7;
        if (wind >= 2 && wind <= 7) score += 5;
        if (wind > 10) score -= 10;
        if (temp < 10) score -= Math.min(18, (10 - temp) * 1.8);
        if (isDay === 0) score -= 16;
        return Math.max(5, Math.min(100, Math.round(score)));
      };

      const parseLocalHourKey = (date) => {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        const h = String(date.getHours()).padStart(2, '0');
        return `${y}-${m}-${d}T${h}:00`;
      };

      // ---- Navigation ----
      const switchTab = (tabId) => {
        document.querySelectorAll('.tab-view').forEach(v => v.classList.toggle('active', v.id === `tab-${tabId}`));
        document.querySelectorAll('.nav-btn').forEach(b => {
          const on = b.dataset.tab === tabId;
          b.classList.toggle('active', on);
          if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
        });
        window.scrollTo(0, 0);
      };

      document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.addEventListener('click', () => switchTab(btn.dataset.tab));
      });

      // ---- Tab 1: Weather Fetch & Render ----
      const fmtClock = (date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

      const loadWeatherCache = () => {
        try {
          const c = JSON.parse(localStorage.getItem(WEATHER_CACHE_KEY) || 'null');
          if (!c || !c.data || !c.data.hourly || !Array.isArray(c.data.hourly.time)) return null;
          if (Math.abs((c.lat ?? 999) - state.location.lat) > 0.01 || Math.abs((c.lon ?? 999) - state.location.lon) > 0.01) return null;
          // 予報が現在時刻をカバーしていない古いキャッシュは使わない
          if (!c.data.hourly.time.some(t => t >= parseLocalHourKey(new Date()))) return null;
          return c;
        } catch (e) { return null; }
      };

      const fetchWeather = async () => {
        const { lat, lon, name } = state.location;
        document.getElementById('currentLocName').textContent = name;
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&hourly=temperature_2m,relative_humidity_2m,precipitation_probability,weather_code,wind_speed_10m,is_day&wind_speed_unit=ms&timezone=Asia%2FTokyo&forecast_days=2`;
        const ctrl = ('AbortController' in window) ? new AbortController() : null;
        const timeoutId = ctrl ? setTimeout(() => ctrl.abort(), 10000) : null;
        try {
          const res = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json();
          if (!data || !data.hourly || !Array.isArray(data.hourly.time) || !data.hourly.time.length) {
            throw new Error('unexpected response');
          }
          weatherData = data;
          const now = new Date();
          try {
            localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify({ fetchedAt: now.toISOString(), lat, lon, name, data }));
          } catch (e) { /* cache is best-effort */ }
          document.getElementById('weatherUpdatedText').textContent =
            `${name}の予報を更新（${fmtClock(now)}）`;
          renderWeather();
          updateReserveCalc();
        } catch (err) {
          const cache = loadWeatherCache();
          if (cache) {
            weatherData = cache.data;
            const fetched = new Date(cache.fetchedAt);
            document.getElementById('weatherUpdatedText').textContent =
              `通信できないため前回の予報を表示中（${name}・${fmtClock(fetched)}取得）`;
            renderWeather();
          } else {
            weatherData = null;
            document.getElementById('judgeTitle').textContent = 'オフライン表示（天気未取得）';
            document.getElementById('judgeDesc').textContent = '通信できないため自動判定できません。操作ナビ・タイマー・お手入れ機能はそのまま使えます。';
            document.getElementById('judgeScore').textContent = '--';
            document.getElementById('statPrecip').textContent = '--%';
            document.getElementById('statHumidity').textContent = '--%';
            document.getElementById('statWind').textContent = '-- m/s';
            document.getElementById('weatherUpdatedText').textContent = '天気取得失敗（ネットワークを確認）';
            document.getElementById('hourlyScroll').innerHTML =
              '<div style="font-size:12px;color:var(--text-sub);padding:8px;">Open-Meteoへ接続できませんでした。「↻ 更新」を押して再試行できます。</div>';
            document.getElementById('bestWindowBadge').textContent = '取得待機中';
          }
          updateReserveCalc();
        } finally {
          if (timeoutId) clearTimeout(timeoutId);
        }
      };

      const renderWeather = () => {
        if (!weatherData || !weatherData.hourly || !Array.isArray(weatherData.hourly.time)) return;
        const h = weatherData.hourly;
        const nowKey = parseLocalHourKey(new Date());
        const startIdx = h.time.findIndex(t => t >= nowKey);
        if (startIdx < 0) return; // 予報が現在時刻を過ぎている（古いデータ）

        const next6 = [];
        for (let i = startIdx; i < Math.min(startIdx + 6, h.time.length); i++) {
          next6.push({
            temp: h.temperature_2m[i] ?? 15,
            hum: h.relative_humidity_2m[i] ?? 50,
            precip: h.precipitation_probability[i] ?? 0,
            code: h.weather_code[i] ?? 0,
            wind: h.wind_speed_10m[i] ?? 0,
            isDay: Array.isArray(h.is_day) ? (h.is_day[i] ?? 1) : 1
          });
        }

        if (!next6.length) return;
        const maxPrecip = Math.max(...next6.map(x => x.precip));
        const avgHum = Math.round(next6.reduce((s, x) => s + x.hum, 0) / next6.length);
        const avgTemp = Math.round(next6.reduce((s, x) => s + (x.temp ?? 15), 0) / next6.length);
        const avgWind = (next6.reduce((s, x) => s + x.wind, 0) / next6.length).toFixed(1);
        const mostlyNight = next6.filter(x => x.isDay === 0).length >= 4;
        const score = calcLaundryScore(maxPrecip, avgHum, Number(avgWind), avgTemp, mostlyNight ? 0 : 1);

        document.getElementById('statPrecip').textContent = `${maxPrecip}%`;
        document.getElementById('statHumidity').textContent = `${avgHum}%`;
        document.getElementById('statWind').textContent = `${avgWind} m/s`;
        document.getElementById('judgeScore').textContent = String(score);

        const card = document.getElementById('judgeCard');
        card.classList.remove('mode-dry', 'mode-room');

        if (maxPrecip >= 50 || score < 45) {
          recommendedSceneId = 'washdry';
          card.classList.add('mode-dry');
          document.getElementById('judgeTitle').textContent = '「洗〜乾」コース推奨';
          document.getElementById('judgeDesc').textContent = '雨や高湿度の予報です。4.5kg以下で乾燥まで任せるのが安心です（約170分）。';
        } else if (maxPrecip >= 25 || avgHum >= 72 || score < 70) {
          recommendedSceneId = 'ouchi';
          card.classList.add('mode-room');
          document.getElementById('judgeTitle').textContent = '部屋干し＋脱水長め推奨';
          document.getElementById('judgeDesc').textContent = '少し乾きにくい予報です。「おうち流」で脱水を6分に伸ばすか、仕上げにハンガー乾燥が快適です。';
        } else if (mostlyNight || avgTemp < 10) {
          recommendedSceneId = 'std';
          card.classList.add('mode-room');
          document.getElementById('judgeTitle').textContent = '朝干し・部屋干し向け';
          document.getElementById('judgeDesc').textContent = `雨の心配は低めですが${mostlyNight ? '夜間' : '低気温'}（平均${avgTemp}°C）のため乾きにくいです。予約で朝完了か部屋干し併用が快適です。`;
        } else {
          recommendedSceneId = 'std';
          document.getElementById('judgeTitle').textContent = '外干しOK！「標準」コース';
          document.getElementById('judgeDesc').textContent = '今後6時間は乾きやすいコンディションです。8.0kgまでまとめて外干しできます（約35分）。';
        }

        // Hourly timeline (next 24h)
        const scrollEl = document.getElementById('hourlyScroll');
        let html = '';
        let bestIdx = startIdx;
        let bestScore = -1;

        for (let i = startIdx; i < Math.min(startIdx + 24, h.time.length); i++) {
          const isTomorrow = h.time[i].slice(0, 10) !== nowKey.slice(0, 10);
          const tStr = (isTomorrow ? '明日 ' : '') + h.time[i].slice(11, 16);
          const precip = h.precipitation_probability[i] ?? 0;
          const hum = h.relative_humidity_2m[i] ?? 50;
          const wind = h.wind_speed_10m[i] ?? 0;
          const temp = Math.round(h.temperature_2m[i] ?? 0);
          const code = h.weather_code[i] ?? 0;
          const isDay = Array.isArray(h.is_day) ? (h.is_day[i] ?? 1) : 1;
          const hs = calcLaundryScore(precip, hum, wind, temp, isDay);
          if (hs > bestScore) { bestScore = hs; bestIdx = i; }
          const cls = precip >= 50 ? 'rain' : (hs >= 72 ? 'good' : 'warn');
          html += `
            <div class="hour-pill ${cls}">
              <div class="h-time">${tStr}</div>
              <div class="h-icon">${weatherEmoji(code)}</div>
              <div class="h-temp">${temp}°</div>
              <div class="h-meta">傘${precip}%</div>
              <div class="h-meta">湿${hum}%</div>
            </div>
          `;
        }
        scrollEl.innerHTML = html;

        const bestTime = h.time[bestIdx]
          ? ((h.time[bestIdx].slice(0, 10) !== nowKey.slice(0, 10) ? '明日 ' : '') + h.time[bestIdx].slice(11, 16))
          : '--:--';
        document.getElementById('bestWindowBadge').textContent =
          bestScore >= 70 ? `最適: ${bestTime}頃 (${bestScore}点)` : `乾燥重視 (${bestScore}点)`;
      };

      document.getElementById('judgeCtaBtn').addEventListener('click', () => {
        selectScene(recommendedSceneId);
        switchTab('guide');
      });

      document.getElementById('refreshWeatherBtn').addEventListener('click', () => {
        showToast('天気を更新しています...');
        fetchWeather();
      });

      let lastLogAt = 0;
      const logGuard = () => { const t = Date.now(); if (t - lastLogAt < 1000) return false; lastLogAt = t; return true; };
      document.getElementById('logWashBtn').addEventListener('click', () => {
        if (!logGuard()) return;
        state.lastWashAt = new Date().toISOString();
        saveState();
        showToast('洗濯ログを記録しました');
      });

      document.getElementById('logDryBtn').addEventListener('click', () => {
        if (!logGuard()) return;
        state.lastWashAt = new Date().toISOString();
        state.dryCountSinceClean += 1;
        saveState();
        renderMaint();
        showToast('洗〜乾を記録しました');
      });

      // ---- Location Modal ----
      const locModal = document.getElementById('locModal');
      const openLocModal = () => {
        document.getElementById('customLatInput').value = state.location.lat;
        document.getElementById('customLonInput').value = state.location.lon;
        const sel = document.getElementById('cityPresetSelect');
        const matched = [...sel.options].find(o => o.value.startsWith(state.location.name + '|'));
        if (matched) sel.value = matched.value;
        locModal.classList.add('open');
        document.getElementById('closeLocModalBtn').focus();
      };
      document.getElementById('openLocModalBtn').addEventListener('click', openLocModal);
      document.getElementById('closeLocModalBtn').addEventListener('click', () => locModal.classList.remove('open'));
      locModal.addEventListener('click', (e) => { if (e.target === locModal) locModal.classList.remove('open'); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') locModal.classList.remove('open'); });

      document.getElementById('cityPresetSelect').addEventListener('change', (e) => {
        const [, lat, lon] = e.target.value.split('|');
        document.getElementById('customLatInput').value = lat;
        document.getElementById('customLonInput').value = lon;
      });

      document.getElementById('applyLocBtn').addEventListener('click', () => {
        const lat = parseFloat(document.getElementById('customLatInput').value);
        const lon = parseFloat(document.getElementById('customLonInput').value);
        if (Number.isNaN(lat) || Number.isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
          showToast('正しい緯度・経度を入力してください');
          return;
        }
        const selVal = document.getElementById('cityPresetSelect').value.split('|');
        const name = (Math.abs(parseFloat(selVal[1]) - lat) < 0.01 && Math.abs(parseFloat(selVal[2]) - lon) < 0.01)
          ? selVal[0]
          : 'カスタム地点';
        state.location = { name, lat, lon };
        saveState();
        locModal.classList.remove('open');
        fetchWeather();
        showToast(`${name}に設定しました`);
      });

      document.getElementById('useGpsBtn').addEventListener('click', () => {
        if (!navigator.geolocation) {
          showToast('この環境ではGPSが利用できません');
          return;
        }
        showToast('現在地を取得中...');
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            state.location = {
              name: '現在地',
              lat: Number(pos.coords.latitude.toFixed(4)),
              lon: Number(pos.coords.longitude.toFixed(4))
            };
            saveState();
            locModal.classList.remove('open');
            fetchWeather();
            showToast('現在地の天気を取得します');
          },
          (err) => showToast(err && err.code === 1
            ? '位置情報が許可されていません。都市一覧から選べます。'
            : '現在地を取得できませんでした。都市一覧から選べます。'),
          { timeout: 8000, maximumAge: 600000 }
        );
      });

      // ---- Tab 2: Scene Selector & Panel Replica ----
      const renderSceneGrid = () => {
        const grid = document.getElementById('sceneGrid');
        grid.innerHTML = scenes.map(sc => `
          <button type="button" class="scene-btn" data-scene="${sc.id}" aria-pressed="false">
            <span class="s-ico">${sc.icon}</span>
            <span class="s-name">${sc.name}</span>
            <span class="s-tag">${sc.tag}</span>
          </button>
        `).join('');
        grid.querySelectorAll('.scene-btn').forEach(btn => {
          btn.addEventListener('click', () => selectScene(btn.dataset.scene));
        });
      };

      const selectScene = (id) => {
        const sc = scenes.find(x => x.id === id) || scenes[0];
        document.querySelectorAll('.scene-btn').forEach(b => {
          const on = b.dataset.scene === sc.id;
          b.classList.toggle('active', on);
          b.setAttribute('aria-pressed', String(on));
        });
        document.getElementById('selectedSceneTitle').textContent = `${sc.icon} ${sc.name} の操作手順`;
        document.getElementById('selectedSceneCap').textContent = sc.cap;
        document.getElementById('panelLedTime').textContent = sc.ledTime;
        document.getElementById('panelLedMode').innerHTML = sc.ledMode.replace('\n', '<br>');

        // Clear previous highlights
        document.querySelectorAll('[data-pbtn]').forEach(el => {
          el.classList.remove('hl-step');
          const old = el.querySelector('.step-badge');
          if (old) old.remove();
        });
        document.querySelectorAll('[data-lamp]').forEach(el => el.classList.remove('on'));

        // Apply lamps
        sc.lamps.forEach(lamp => {
          const el = document.querySelector(`[data-lamp="${lamp}"]`);
          if (el) el.classList.add('on');
        });

        // Apply numbered button highlights
        sc.buttons.forEach((btnKey, idx) => {
          const el = document.querySelector(`[data-pbtn="${btnKey}"]`);
          if (el) {
            el.classList.add('hl-step');
            const badge = document.createElement('span');
            badge.className = 'step-badge';
            badge.textContent = String(idx + 1);
            el.appendChild(badge);
          }
        });

        document.getElementById('sceneStepsList').innerHTML = sc.steps.map((s, i) => `
          <li class="step-item">
            <span class="step-num">${i + 1}</span>
            <span>${s}</span>
          </li>
        `).join('');

        const noteBox = document.getElementById('sceneNoteBox');
        if (sc.note) {
          noteBox.textContent = sc.note;
          noteBox.classList.remove('hidden');
        } else {
          noteBox.classList.add('hidden');
        }
      };

      // Tapping buttons directly on the replica shows a quick hint
      const buttonHints = {
        power: '電源「入」を押します',
        start: '設定が終わったら「スタート/一時停止」',
        water: '水量を12〜44Lで手動調整できます',
        reserve: '1〜24時間後に運転終了を予約できます',
        wash: '洗い時間（分）を変更します',
        rinse: 'すすぎ回数（注水1/2回など）を変更します',
        spin: '脱水時間（1・3・6分など）を変更します',
        dry: '短押しで乾燥時間、3秒長押しで「低温」モード',
        bath: 'ふろ水ポンプを使う時に押します（標準49L節水）',
        course: '標準／おうち流／10分洗濯／サッと予洗い／毛布を切替',
        mode: '洗濯／洗〜乾／乾燥を切替',
        hanger: '付属ハンガーで乾燥・消臭',
        tech: 'ガンコ汚れ／おしゃれ着／シワ抑えを切替',
        clean: '槽クリーン運転を開始します'
      };
      document.querySelectorAll('[data-pbtn]').forEach(el => {
        el.addEventListener('click', () => {
          const hint = buttonHints[el.dataset.pbtn];
          if (hint) showToast(hint);
        });
      });

      // ---- Tab 3: Reserve Calculator ----
      const updateReserveCalc = () => {
        const val = document.getElementById('targetTimeInput').value;
        if (!val) return;
        const [hh, mm] = val.split(':').map(Number);
        const now = new Date();
        const target = new Date(now);
        target.setHours(hh, mm, 0, 0);
        if (target <= now) target.setDate(target.getDate() + 1);

        const diffHoursExact = (target - now) / (1000 * 60 * 60);
        const roundedH = Math.round(diffHoursExact);
        const box = document.getElementById('reserveResultBox');
        const hText = document.getElementById('reserveHoursText');
        const wNote = document.getElementById('reserveWeatherNote');

        const dayLbl = target.toDateString() === now.toDateString() ? '今日' : '明日';

        if (roundedH < 1) {
          box.classList.add('warn');
          hText.textContent = '1時間未満（予約不要）';
          wNote.textContent = '今すぐ「スタート」すれば目標時刻に間に合います。';
          return;
        }
        box.classList.remove('warn');
        const finishAt = new Date(now.getTime() + roundedH * 60 * 60 * 1000);
        const diffMin = Math.round((finishAt - target) / 60000);
        const diffText = diffMin === 0 ? '希望時刻ぴったり'
          : diffMin > 0 ? `希望より約${diffMin}分遅く完了`
          : `希望より約${-diffMin}分早く完了`;
        hText.textContent = `${roundedH}時間後（${dayLbl} ${fmtClock(finishAt)}頃完了・${diffText}）`;

        if (weatherData && weatherData.hourly && Array.isArray(weatherData.hourly.time)) {
          const targetKey = parseLocalHourKey(target);
          const idx = weatherData.hourly.time.findIndex(t => t >= targetKey);
          if (idx >= 0) {
            const code = weatherData.hourly.weather_code[idx] ?? 0;
            const precip = weatherData.hourly.precipitation_probability[idx] ?? 0;
            const hum = weatherData.hourly.relative_humidity_2m[idx] ?? 0;
            const advice = precip >= 50
              ? '雨予報のため「洗〜乾（4.5kg以下）」がおすすめです。'
              : hum >= 75
                ? '湿度が高めのため、部屋干し＋脱水長めか乾燥併用が安心です。'
                : '外干し日和の予報です。';
            wNote.textContent = `${weatherEmoji(code)} ${weatherLabel(code)}・降水${precip}%・湿度${hum}%：${advice}（予約時は洗剤を奥の投入口へ）`;
            return;
          }
        }
        wNote.textContent = '※予約時は洗剤を「奥の投入口（漂白剤・予約時洗剤）」へ入れてください。';
      };

      document.getElementById('targetTimeInput').addEventListener('input', updateReserveCalc);
      setInterval(updateReserveCalc, 60000);
      document.querySelectorAll('[data-rpreset]').forEach(btn => {
        btn.addEventListener('click', () => {
          document.getElementById('targetTimeInput').value = btn.dataset.rpreset;
          updateReserveCalc();
        });
      });

      // ---- Tab 3: Countdown Timer (sleep-safe via target timestamp) ----
      let timerTotalSec = 35 * 60;
      let timerLeftSec = 35 * 60;
      let timerEndMs = null;
      let timerHandle = null;

      const formatSec = (s) => {
        const safe = Math.max(0, Math.floor(s));
        const hrs = Math.floor(safe / 3600);
        const mins = Math.floor((safe % 3600) / 60);
        const secs = safe % 60;
        if (hrs > 0) return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      };

      const persistTimer = () => {
        state.activeTimer = { totalSec: timerTotalSec, leftSec: timerLeftSec, endMs: timerEndMs };
        saveState();
      };

      const renderTimer = () => {
        document.getElementById('countdownClock').textContent = formatSec(timerLeftSec);
        document.getElementById('timerToggleBtn').textContent = timerEndMs ? '⏸ 一時停止' : '▶ スタート';
      };

      const tickTimer = () => {
        if (!timerEndMs) return;
        const remain = Math.ceil((timerEndMs - Date.now()) / 1000);
        if (remain <= 0) {
          timerLeftSec = 0;
          timerEndMs = null;
          clearInterval(timerHandle);
          timerHandle = null;
          document.getElementById('countdownEndText').textContent = 'おつかれさまです！運転完了目安です';
          showToast('洗濯完了の目安時間です！');
          if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
          persistTimer();
        } else {
          timerLeftSec = remain;
        }
        renderTimer();
      };

      const startTimerLoop = () => {
        if (timerHandle) clearInterval(timerHandle);
        timerHandle = setInterval(tickTimer, 500);
      };

      const setTimerPreset = (mins) => {
        if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
        timerEndMs = null;
        timerTotalSec = mins * 60;
        timerLeftSec = timerTotalSec;
        document.getElementById('countdownEndText').textContent = '開始すると終了予定時刻を表示します';
        persistTimer();
        renderTimer();
      };

      // Restore timer if user reloaded or returned from sleep
      if (state.activeTimer && typeof state.activeTimer === 'object') {
        const at = state.activeTimer;
        timerTotalSec = (typeof at.totalSec === 'number' && at.totalSec > 0) ? at.totalSec : 35 * 60;
        if (typeof at.endMs === 'number' && at.endMs > Date.now()) {
          timerEndMs = at.endMs;
          const endAt = new Date(timerEndMs);
          document.getElementById('countdownEndText').textContent =
            `終了予定: ${fmtClock(endAt)}`;
          tickTimer();
          startTimerLoop();
        } else if (typeof at.endMs === 'number') {
          timerLeftSec = 0;
          timerEndMs = null;
          document.getElementById('countdownEndText').textContent = 'おつかれさまです！運転完了目安です';
        } else {
          timerLeftSec = (typeof at.leftSec === 'number' && at.leftSec >= 0) ? at.leftSec : timerTotalSec;
        }
        document.querySelectorAll('[data-tpreset]').forEach(b =>
          b.classList.toggle('active', Number(b.dataset.tpreset) * 60 === timerTotalSec));
      }

      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) { if (timerEndMs) tickTimer(); updateReserveCalc(); }
      });

      document.querySelectorAll('[data-tpreset]').forEach(btn => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('[data-tpreset]').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          setTimerPreset(Number(btn.dataset.tpreset));
        });
      });

      document.getElementById('timerToggleBtn').addEventListener('click', () => {
        if (timerEndMs) {
          tickTimer();
          if (!timerEndMs) { renderTimer(); return; } // ちょうど完了した場合は一時停止表示にしない
          clearInterval(timerHandle);
          timerHandle = null;
          timerEndMs = null;
          document.getElementById('countdownEndText').textContent = '一時停止中';
          persistTimer();
          renderTimer();
          return;
        }
        if (timerLeftSec <= 0) timerLeftSec = timerTotalSec;
        timerEndMs = Date.now() + timerLeftSec * 1000;
        const endAt = new Date(timerEndMs);
        document.getElementById('countdownEndText').textContent =
          `終了予定: ${String(endAt.getHours()).padStart(2, '0')}:${String(endAt.getMinutes()).padStart(2, '0')}`;
        persistTimer();
        startTimerLoop();
        renderTimer();
      });

      document.getElementById('timerResetBtn').addEventListener('click', () => {
        if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
        timerEndMs = null;
        timerLeftSec = timerTotalSec;
        document.getElementById('countdownEndText').textContent = '開始すると終了予定時刻を表示します';
        persistTimer();
        renderTimer();
      });

      // ---- Tab 3: Detergent Table ----
      const renderDetTable = () => {
        const tbody = document.getElementById('detTableBody');
        tbody.innerHTML = state.detergent.map((row, idx) => {
          const bars = [1, 2, 3, 4].map(n => `<i class="${n <= row.level ? 'on' : ''}"></i>`).join('');
          return `
            <tr>
              <td><span class="mini-bars" aria-label="目安${row.level}">${bars}</span></td>
              <td><input type="text" data-det-wash="${idx}" aria-label="目安${row.level}の洗剤量" value="${escapeHtml(row.wash)}"></td>
              <td><input type="text" data-det-soft="${idx}" aria-label="目安${row.level}の柔軟剤量" value="${escapeHtml(row.soft)}"></td>
            </tr>
          `;
        }).join('');
      };

      const escapeHtml = (str) => String(str || '').replace(/[&<>"']/g, (m) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      }[m]));

      const collectDetergent = () => {
        state.detergent.forEach((row, idx) => {
          const wEl = document.querySelector(`[data-det-wash="${idx}"]`);
          const sEl = document.querySelector(`[data-det-soft="${idx}"]`);
          if (wEl) row.wash = wEl.value;
          if (sEl) row.soft = sEl.value;
        });
      };
      let detSaveTimer = null;
      document.getElementById('detTableBody').addEventListener('input', () => {
        clearTimeout(detSaveTimer);
        detSaveTimer = setTimeout(() => { collectDetergent(); saveState(); }, 600);
      });
      document.getElementById('saveDetBtn').addEventListener('click', () => {
        collectDetergent();
        saveState();
        showToast('洗剤メモを保存しました');
      });

      // ---- Tab 4: Maintenance & Error Dictionary ----
      const daysAgo = (iso) => {
        if (!iso) return null;
        const then = new Date(iso);
        if (Number.isNaN(then.getTime())) return null;
        const startOfDay = (dt) => new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
        return Math.max(0, Math.round((startOfDay(new Date()) - startOfDay(then)) / 86400000));
      };

      const renderMaint = () => {
        const exhaustBase = (state.maint.exhaust && state.maint.exhaust.dryBase) || 0;
        document.getElementById('dryCountBadge').textContent = `乾燥カウント（排気掃除から）: ${Math.max(0, state.dryCountSinceClean - exhaustBase)}回`;
        let alertCount = 0;
        const html = maintDefs.map(def => {
          const rec = state.maint[def.key] || { lastAt: null };
          const d = daysAgo(rec.lastAt);
          const needByDays = d !== null && d >= def.cycleDays;
          const drySince = Math.max(0, state.dryCountSinceClean - (rec.dryBase || 0));
          const needByDry = def.dryThreshold && drySince >= def.dryThreshold;
          const status = (needByDays || needByDry) ? 'warn' : (d === null ? 'none' : 'ok');
          if (status === 'warn') alertCount += 1;

          const badge = status === 'warn'
            ? '<span class="badge badge-red">要掃除</span>'
            : status === 'ok'
              ? '<span class="badge badge-green">良好</span>'
              : '<span class="badge badge-amber">未記録</span>';

          const dateText = d === null
            ? 'まだ記録がありません'
            : d === 0 ? '今日お手入れ済み' : `${d}日前にお手入れ`;

          const dryExtra = def.dryThreshold
            ? ` / 前回掃除から乾燥${drySince}回（目安${def.dryThreshold}回）`
            : '';

          return `
            <div class="maint-item">
              <div class="maint-top">
                <div class="maint-name">${def.name}</div>
                ${badge}
              </div>
              <div class="maint-meta">${dateText}${dryExtra}<br>${def.tip}</div>
              <button type="button" class="btn btn-soft" data-maint-done="${def.key}" style="width:100%;padding:8px;">
                ✓ 今日お手入れした
              </button>
            </div>
          `;
        }).join('');

        document.getElementById('maintList').innerHTML = html;
        document.getElementById('maintSummaryBadge').textContent = alertCount > 0 ? `要確認 ${alertCount}件` : 'すべて良好/記録待ち';
        document.getElementById('maintSummaryBadge').className = `badge ${alertCount > 0 ? 'badge-red' : 'badge-green'}`;

        const alertEl = document.getElementById('homeMaintAlert');
        if (alertCount > 0) {
          document.getElementById('homeMaintAlertText').textContent = `フィルターなどのお手入れ目安が ${alertCount}件 あります`;
          alertEl.classList.remove('hidden');
        } else {
          alertEl.classList.add('hidden');
        }

        document.querySelectorAll('[data-maint-done]').forEach(btn => {
          btn.addEventListener('click', () => {
            const key = btn.dataset.maintDone;
            state.maint[key] = { lastAt: new Date().toISOString(), dryBase: state.dryCountSinceClean };
            saveState();
            renderMaint();
            showToast('お手入れ記録を更新しました');
          });
        });
      };

      document.getElementById('homeMaintAlert').addEventListener('click', () => switchTab('maint'));
      document.getElementById('homeMaintAlert').addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); switchTab('maint'); }
      });

      const normalizeSearch = (t) => String(t || '')
        .replace(/[Ａ-Ｚａ-ｚ０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
        .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
        .toLowerCase().trim();
      const renderErrors = (filter = '') => {
        const q = normalizeSearch(filter);
        const items = errorDefs.filter(e =>
          !q || normalizeSearch(e.code).includes(q) || normalizeSearch(e.title).includes(q) || normalizeSearch(e.steps.join(' ')).includes(q)
        );
        const list = document.getElementById('errorList');
        if (!items.length) {
          list.innerHTML = '<div style="font-size:12px;color:var(--text-sub);padding:8px;">該当するコードが見つかりませんでした。</div>';
          return;
        }
        list.innerHTML = items.map(e => `
          <div class="err-card">
            <button type="button" class="err-head" aria-expanded="false">
              <span style="display:flex;align-items:center;gap:8px;">
                <span class="err-code">${e.code}</span>
                <span style="font-size:13px;font-weight:700;">${e.title}</span>
              </span>
              <span style="font-size:12px;color:var(--text-sub);">▼</span>
            </button>
            <div class="err-body">
              <ol>${e.steps.map(s => `<li>${s}</li>`).join('')}</ol>
            </div>
          </div>
        `).join('');

        list.querySelectorAll('.err-head').forEach(head => {
          head.addEventListener('click', () => {
            const open = head.parentElement.classList.toggle('open');
            head.setAttribute('aria-expanded', String(open));
          });
        });
      };

      document.getElementById('errorSearchInput').addEventListener('input', (e) => renderErrors(e.target.value));

      // ---- Init ----
      document.querySelectorAll('img[data-fallback-img]').forEach((img) => {
        img.addEventListener('error', () => { img.style.display = 'none'; });
        if (img.complete && img.naturalWidth === 0) img.style.display = 'none';
      });
      renderSceneGrid();
      selectScene('std');
      renderTimer();
      renderDetTable();
      renderMaint();
      renderErrors();
      updateReserveCalc();
      const cachedWeather = loadWeatherCache();
      if (cachedWeather) {
        weatherData = cachedWeather.data;
        document.getElementById('weatherUpdatedText').textContent =
          `${state.location.name}の前回の予報を表示中（${fmtClock(new Date(cachedWeather.fetchedAt))}取得・更新中）`;
        renderWeather();
        updateReserveCalc();
      }
      fetchWeather();
      if ('serviceWorker' in navigator) {
        const hadController = !!navigator.serviceWorker.controller;
        let swReloaded = false;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (hadController && !swReloaded) { swReloaded = true; location.reload(); }
        });
        window.addEventListener('load', () => {
          navigator.serviceWorker.register('./sw.js').then((reg) => reg.update()).catch(() => {});
        });
      }

    })();
