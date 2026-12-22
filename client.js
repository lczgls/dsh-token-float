window.__ModuleLoader__.load({
	id: "dsh-token-float",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		const React = require("react");
		const h = React.createElement;
		const useSyncExternalStore = React.useSyncExternalStore;
		const useCallback = React.useCallback;

		/** Browser-local settings key. */
		const SETTINGS_KEY = "dsh.token-float.settings.v3";
		/**
		 * Browser-local cache of the Host's per-day figure. "Today" is owned by the
		 * Host ledger; this cache only lets the row paint the last known value before
		 * the first poll answers.
		 */
		const DAY_KEY = "dsh.token-float.day.v1";
		/** Host route that keeps the same per-day figure on disk (404 on older Hosts). */
		const LEDGER_ROUTE = "/dsh-token-float-api/ledger";
		/** Host route that stores the "poor mode" switch (run only off-peak). */
		const POOR_ROUTE = "/dsh-token-float-api/poor-mode";
		/** Host route that grants one confirmed peak-hours send for a Session. */
		const POOR_ALLOW_ROUTE = "/dsh-token-float-api/poor-allow";
		/** Silence after which a running turn is reported as local work, not model billing. */
		const BURN_WINDOW_MS = 120000;

		const zh = {
			title: "本会话实时消耗",
			session: "本会话",
			running: "消耗中",
			idle: "不消耗",
			local: "本机执行",
			context: "上下文",
			rowInput: "输入·未命中",
			rowCacheRead: "输入·缓存命中",
			rowCacheWrite: "缓存写入",
			rowOutput: "输出",
			total: "合计",
			today: "今日已用",
			balance: "余额",
			lowBalance: "余额不足",
			bonus: "含赠金",
			lastTurn: "上一轮",
			peak: "峰谷",
			peakLabel: "高峰价",
			offLabel: "谷价",
			toOff: "距谷价",
			toPeak: "距峰价",
			pricing: "价目表",
			auto: "内置价目表",
			manual: "手动单价",
			useAuto: "跟随内置",
			useManual: "改手动",
			pricingHint: "内置价目表按 DeepSeek 峰谷价（元/百万 token）",
			manualHint: "手动单价（每百万 token）",
			priceInput: "未命中",
			priceCacheRead: "命中",
			priceCacheWrite: "缓存写",
			priceOutput: "输出",
			reset: "恢复默认",
			note: "估算，非账单",
			collapse: "收起",
			configSummary: "侧边栏底部的本会话 token 与金额读数：峰谷计价、真实余额、每日账本。",
			configPricing: "计价方式",
			configCurrency: "币种",
			configExpanded: "默认展开明细",
			configNote: "金额按 DeepSeek 官方峰谷价本地估算，不是账单；余额来自账号服务。",
			configReset: "恢复默认",
			configPoorMode: "穷鬼模式 · 峰价停止运行",
			configPoorNote: "开启后：峰价时段（北京时间工作日 9–12、14–18，节假日除外）自动暂停运行；点击发送会先弹窗确认，确定后本次运行按峰价执行；谷价时段自动恢复；关闭则随时可运行。仅对 DeepSeek 计价生效。",
			poorOff: "已关闭",
			poorOnPeak: "峰价时段 · 已暂停",
			poorOnOff: "谷价时段 · 运行中",
			poorSwitch: "穷鬼模式",
			poorSwitchTitle: "穷鬼模式：峰价时段自动暂停，发送前弹窗确认；谷价自动恢复",
			peakDialogTitle: "当前为峰价时段，是否发送？",
			peakDialogBody: "现在发送会立即执行并消耗 token，按 DeepSeek 峰价计费（约为谷价的 2 倍）。取消会保留草稿，不会发送。",
			peakDialogToOff: "距谷价还有",
			peakDialogOff: "已进入谷价时段，将按谷价计费。",
			peakDialogSend: "确定发送",
			peakDialogSending: "正在确认…",
			peakDialogCancel: "取消",
			peakDialogError: "无法确认本次发送：",
			peakDialogError404: "Host 尚未加载新的放行接口，请重启 dsh-web 后重试。"
		};

		const en = {
			title: "Live session usage",
			session: "Session",
			running: "billing",
			idle: "idle",
			local: "local run",
			context: "context",
			rowInput: "In · miss",
			rowCacheRead: "In · hit",
			rowCacheWrite: "Cache write",
			rowOutput: "Out",
			total: "Total",
			today: "Today",
			balance: "Balance",
			lowBalance: "Low balance",
			bonus: "incl. bonus",
			lastTurn: "Last turn",
			peak: "Pricing",
			peakLabel: "peak",
			offLabel: "off-peak",
			toOff: "to off-peak",
			toPeak: "to peak",
			pricing: "Prices",
			auto: "Built-in table",
			manual: "Manual prices",
			useAuto: "Use built-in",
			useManual: "Custom",
			pricingHint: "Built-in DeepSeek peak/off-peak table (CNY per 1M tokens)",
			manualHint: "Manual prices per 1M tokens",
			priceInput: "Miss",
			priceCacheRead: "Hit",
			priceCacheWrite: "Cache write",
			priceOutput: "Output",
			reset: "Reset",
			note: "estimate, not a bill",
			collapse: "Collapse",
			configSummary: "Token and cost readout in the sidebar foot: peak/off-peak pricing, the real account balance and a durable daily ledger.",
			configPricing: "Pricing",
			configCurrency: "Currency",
			configExpanded: "Expand details by default",
			configNote: "Cost is estimated locally from DeepSeek's official peak/off-peak table — not a bill. Balance comes from the account service.",
			configReset: "Reset to defaults",
			configPoorMode: "Poor mode · pause at peak",
			configPoorNote: "When on: runs pause during DeepSeek peak hours (Beijing weekdays 09:00–12:00, 14:00–18:00, holidays excluded); clicking send asks first and the confirmed run proceeds at peak rates; off-peak resumes automatically; when off, the model runs anytime. Applies to DeepSeek pricing only.",
			poorOff: "Off",
			poorOnPeak: "Peak hours · paused",
			poorOnOff: "Off-peak · running",
			poorSwitch: "Poor mode",
			poorSwitchTitle: "Poor mode: pause at peak hours, confirm before sending; resume off-peak",
			peakDialogTitle: "Peak hours — send anyway?",
			peakDialogBody: "Sending now runs immediately and consumes tokens at DeepSeek peak rates (about 2× off-peak). Cancel keeps your draft and sends nothing.",
			peakDialogToOff: "off-peak in",
			peakDialogOff: "Off-peak now — this will bill at off-peak rates.",
			peakDialogSend: "Send anyway",
			peakDialogSending: "Confirming…",
			peakDialogCancel: "Cancel",
			peakDialogError: "Could not confirm this send: ",
			peakDialogError404: "The Host has not loaded the new allow route yet. Restart dsh-web and try again."
		};

		/** Locale namespace of the widget copy. */
		const NS = "token-float";
		/** Package name; the keyed `plugins.bundle.config` slot keys its page by this. */
		const PKG_NAME = "dsh-token-float";
		/** Active locale id, refreshed from the app's locale service on every publish. */
		let localeId = "";

		function dictFor(lang) {
			return String(lang || "").toLowerCase().startsWith("en") ? en : zh;
		}

		function t_row(key) {
			const lang = String(localeId || document.documentElement.lang || navigator.language || "zh");
			return dictFor(lang)[key] ?? key;
		}

		/**
		 * DeepSeek's published pay-as-you-go sheet, CNY per million tokens.
		 * Peak = Beijing weekdays 09:00-12:00 and 14:00-18:00, excluding Chinese
		 * statutory holidays; weekends (even make-up workdays) and holidays bill at
		 * half the peak rate. See the official pricing page linked in README.
		 */
		const PRICING = {
			flash: { id: "flash", name: "V4.1 Flash", peak: { hit: 0.04, miss: 2, out: 8 }, off: { hit: 0.02, miss: 1, out: 4 } },
			pro: { id: "pro", name: "V4 Pro", peak: { hit: 0.3, miss: 9, out: 27 }, off: { hit: 0.15, miss: 4.5, out: 13.5 } }
		};

		/**
		 * Chinese statutory holidays that fall on weekdays (State Council arrangements
		 * for 2026/2027). The official rule exempts statutory holidays from the peak
		 * window; keep this in sync with recalc.mjs when a new year is published.
		 */
		const WORKDAY_HOLIDAYS = new Set([
			// 2026
			"2026-01-01", "2026-01-02", "2026-02-16", "2026-02-17", "2026-02-18", "2026-02-19", "2026-02-20", "2026-02-23",
			"2026-04-06", "2026-05-01", "2026-05-04", "2026-05-05", "2026-06-19", "2026-09-25",
			"2026-10-01", "2026-10-02", "2026-10-05", "2026-10-06", "2026-10-07",
			// 2027
			"2027-01-01", "2027-02-05", "2027-02-08", "2027-02-09", "2027-02-10", "2027-02-11", "2027-02-12",
			"2027-04-05", "2027-05-03", "2027-05-04", "2027-05-05", "2027-06-09", "2027-09-15",
			"2027-10-01", "2027-10-04", "2027-10-05", "2027-10-06", "2027-10-07"
		]);

		function modelKind(modelId) {
			const id = String(modelId ?? "").toLowerCase();
			if (id.includes("pro")) return "pro";
			return "flash";
		}

		/** Beijing wall clock as (day index since epoch, minute of day, weekday Mon=0). */
		function beijingClock(nowMs) {
			const total = Math.floor((nowMs + 8 * 3600 * 1000) / 60000);
			const day = Math.floor(total / 1440);
			const minute = total - day * 1440;
			return { day, minute, weekday: (day + 3) % 7 };
		}

		/** Peak-ness of a Beijing local day/minute; weekends and statutory holidays are off-peak. */
		function isPeakAt(day, minute) {
			const weekday = (day + 3) % 7;
			if (weekday >= 5) return false;
			const date = new Date(day * 86400000).toISOString().slice(0, 10);
			if (WORKDAY_HOLIDAYS.has(date)) return false;
			return (minute >= 540 && minute < 720) || (minute >= 840 && minute < 1080);
		}

		const BOUNDARIES = [0, 540, 720, 840, 1080];

		/** Current tier plus the next instant the tier actually changes. */
		function tierInfo(nowMs) {
			const clock = beijingClock(nowMs);
			const peak = isPeakAt(clock.day, clock.minute);
			let switchAt = null;
			let switchPeak = peak;
			for (let d = clock.day; d <= clock.day + 2 && switchAt === null; d += 1) {
				for (const boundary of BOUNDARIES) {
					if (d === clock.day && boundary <= clock.minute) continue;
					const candidate = isPeakAt(d, boundary);
					if (candidate !== peak) {
						switchAt = (d * 1440 + boundary - (clock.day * 1440 + clock.minute)) * 60000;
						switchPeak = candidate;
						break;
					}
				}
			}
			return { peak, switchAt, switchPeak };
		}

		function formatDuration(ms) {
			if (!Number.isFinite(ms) || ms <= 0) return "";
			const minutes = Math.round(ms / 60000);
			const hours = Math.floor(minutes / 60);
			const rest = minutes % 60;
			if (hours <= 0) return rest + "m";
			return hours + "h" + (rest > 0 ? String(rest).padStart(2, "0") + "m" : "");
		}

		function todayKey(nowMs) {
			const offset = new Date(nowMs + 8 * 3600 * 1000);
			return offset.toISOString().slice(0, 10);
		}

		function readJSON(key, fallback) {
			try {
				const raw = window.localStorage.getItem(key);
				if (!raw) return fallback;
				const parsed = JSON.parse(raw);
				return parsed && typeof parsed === "object" ? parsed : fallback;
			} catch {
				return fallback;
			}
		}

		function writeJSON(key, value) {
			try {
				window.localStorage.setItem(key, JSON.stringify(value));
			} catch {}
		}

		const DEFAULT_SETTINGS = {
			pricingMode: "auto",
			currency: "\u00a5",
			priceInput: 2,
			priceCacheRead: 0.04,
			priceCacheWrite: 2,
			priceOutput: 8,
			expanded: false,
			pricingOpen: false
		};

		function loadSettings() {
			const stored = readJSON(SETTINGS_KEY, {});
			const merged = { ...DEFAULT_SETTINGS };
			for (const key of Object.keys(DEFAULT_SETTINGS)) {
				if (typeof stored[key] === typeof DEFAULT_SETTINGS[key]) merged[key] = stored[key];
			}
			return merged;
		}

		/**
		 * One settings document, shared by the sidebar row and the plugin config page.
		 *
		 * They live in different slots and either can mount alone (the config page is
		 * reachable without the row, the row without ever opening settings), so the
		 * state cannot hang off a single component — it lives here and both subscribe.
		 */
		const settingsListeners = new Set();
		let settingsValue = loadSettings();

		function readSettings() {
			return settingsValue;
		}

		function writeSettings(patch) {
			settingsValue = { ...settingsValue, ...patch };
			writeJSON(SETTINGS_KEY, settingsValue);
			for (const listener of settingsListeners) {
				try {
					listener();
				} catch {}
			}
		}

		function subscribeSettings(listener) {
			settingsListeners.add(listener);
			return () => settingsListeners.delete(listener);
		}

		/**
		 * "Poor mode": run the model only when DeepSeek bills at off-peak. The
		 * Host is the authority (it gates and parks runs at the agent boundary);
		 * this half mirrors the switch and asks for confirmation before sending at
		 * peak hours (the user may let this one run through at peak pricing).
		 */
		const poorListeners = new Set();
		let poorState = { enabled: false, loaded: false };
		let poorWriting = false;

		function subscribePoor(listener) {
			poorListeners.add(listener);
			return () => poorListeners.delete(listener);
		}

		function publishPoor(patch) {
			poorState = { ...poorState, ...patch };
			for (const listener of poorListeners) {
				try {
					listener();
				} catch {}
			}
		}

		function pullPoor() {
			return fetch(POOR_ROUTE, { headers: { accept: "application/json" } })
				.then((response) => (response.ok ? response.json() : null))
				.then((payload) => {
					if (payload && typeof payload === "object" && typeof payload.enabled === "boolean") {
						publishPoor({ enabled: payload.enabled, loaded: true });
					}
				})
				.catch(() => {});
		}

		function setPoorEnabled(enabled) {
			if (poorWriting) return;
			poorWriting = true;
			publishPoor({ enabled: enabled === true });
			fetch(POOR_ROUTE, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ enabled: enabled === true })
			})
				.then((response) => (response.ok ? response.json() : null))
				.then((payload) => {
					if (payload && typeof payload === "object" && typeof payload.enabled === "boolean") {
						publishPoor({ enabled: payload.enabled, loaded: true });
					}
				})
				.catch(() => {})
				.finally(() => {
					poorWriting = false;
				});
		}

		/** Plain status line for the settings page. */
		function poorStatusText() {
			if (!poorState.enabled) return t_row("poorOff");
			const tier = tierInfo(Date.now());
			return tier.peak ? t_row("poorOnPeak") : t_row("poorOnOff");
		}

		/**
		 * Peak-hours send confirmation. The Host still owns the gate: confirming
		 * first asks for a one-shot permit (`poor-allow`), then replays the original
		 * submit so the draft and attachments stay untouched while the dialog is open.
		 */
		const poorConfirmListeners = new Set();
		let poorConfirmState = { open: false, sessionId: "", phase: "idle", error: "" };
		let poorPending = null;

		function subscribePoorConfirm(listener) {
			poorConfirmListeners.add(listener);
			return () => poorConfirmListeners.delete(listener);
		}

		function publishPoorConfirm(patch) {
			poorConfirmState = { ...poorConfirmState, ...patch };
			for (const listener of poorConfirmListeners) {
				try {
					listener();
				} catch {}
			}
		}

		function closePoorConfirm() {
			poorPending = null;
			publishPoorConfirm({ open: false, sessionId: "", phase: "idle", error: "" });
		}

		function confirmPoorSend() {
			if (!poorConfirmState.open || poorConfirmState.phase === "sending") return;
			const pending = poorPending;
			if (!pending || !pending.sessionId) {
				closePoorConfirm();
				return;
			}
			publishPoorConfirm({ phase: "sending", error: "" });
			fetch(POOR_ALLOW_ROUTE, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ sessionId: pending.sessionId })
			})
				.then((response) =>
					response
						.json()
						.catch(() => null)
						.then((body) => ({ response, body }))
				)
				.then(({ response, body }) => {
					if (!response.ok || !body || body.ok !== true || body.allowed !== true) {
						const detail =
							response.status === 404
								? t_row("peakDialogError404")
								: body && typeof body.error === "string" && body.error
									? body.error
									: "HTTP " + response.status;
						publishPoorConfirm({ phase: "idle", error: detail });
						return;
					}
					if (typeof body.enabled === "boolean") publishPoor({ enabled: body.enabled, loaded: true });
					const current = poorPending;
					closePoorConfirm();
					if (current && typeof current.original === "function") {
						try {
							current.original.apply(current.shell, current.args);
						} catch (error) {
							try {
								console.error("[token-float] send failed", error);
							} catch {}
						}
					}
				})
				.catch((error) => {
					publishPoorConfirm({
						phase: "idle",
						error: String((error && error.message) || "network error")
					});
				});
		}

		function cancelPoorSend() {
			if (poorConfirmState.phase === "sending") return;
			closePoorConfirm();
		}

		/** Wrap a Session shell's submit: peak + poor mode opens the dialog instead. */
		function poorSubmitGate(sessionId, shell, original, args) {
			if (poorConfirmState.open) return;
			const proceed = () => {
				if (poorState.enabled && tierInfo(Date.now()).peak) {
					poorPending = { sessionId, shell, original, args };
					publishPoorConfirm({ open: true, sessionId, phase: "idle", error: "" });
					return;
				}
				return original.apply(shell, args);
			};
			if (poorState.loaded) return proceed();
			return pullPoor().then(proceed);
		}

		function loadDay() {
			const key = todayKey(Date.now());
			const stored = readJSON(DAY_KEY, null);
			if (stored && stored.date === key && Number.isFinite(stored.cost)) {
				return { date: key, cost: stored.cost };
			}
			return { date: key, cost: 0 };
		}
		function faceSnapshot(face) {
			if (!face || typeof face.getSnapshot !== "function") return void 0;
			try {
				return face.getSnapshot();
			} catch {
				return void 0;
			}
		}

		function formatTokens(value) {
			const n = Number.isFinite(value) ? value : 0;
			if (n < 1000) return String(n);
			if (n < 1e6) return (n / 1000).toFixed(n < 1e4 ? 2 : 1).replace(/\.0+$/, "") + "k";
			return (n / 1e6).toFixed(2) + "M";
		}

		function formatMoney(value, currency) {
			const n = Number.isFinite(value) ? value : 0;
			const digits = n === 0 ? 2 : n < 0.001 ? 5 : n < 0.01 ? 4 : n < 1 ? 3 : 2;
			return currency + n.toFixed(digits);
		}

		function formatPercent(part, whole) {
			if (!whole || whole <= 0) return null;
			const pct = (part / whole) * 100;
			if (!Number.isFinite(pct)) return null;
			return pct >= 10 ? pct.toFixed(0) + "%" : pct.toFixed(1) + "%";
		}

		/**
		 * Live meter source.
		 *
		 * Token totals come from the Session's published projections; the money is
		 * accumulated as the totals grow, each increment priced at the tier in force
		 * when it was observed. That keeps peak/off-peak honest for a long session
		 * instead of repricing all history at the rate of the current minute.
		 */
		function createMeter(ctx) {
			const uiSession = ctx.uiSession;
			const listeners = new Set();
			let subscriptions = [];
			let disposed = false;
			let settings = readSettings();
			let day = loadDay();

			/** Roll the day document over when the Beijing date changes. */
			const rollDay = () => {
				const key = todayKey(Date.now());
				if (day.date !== key) {
					day = { date: key, cost: 0 };
					writeJSON(DAY_KEY, day);
				}
				return day;
			};
			// The config page can change prices while the row is mounted; mirror it live.
			const offSettings = subscribeSettings(() => {
				settings = readSettings();
				publish();
			});

			/** Accounting state, independent of rendering. */
			const state = {
				sessionId: void 0,
				prev: null,
				baselineUsage: null,
				baselinePeak: false,
				increment: 0,
				turnMark: 0,
				lastTurn: null,
				wasRunning: false,
				/** Host-attributed bookkeeping (see accountHost). */
				hostSeen: false,
				hostSessionId: void 0,
				hostPrev: 0,
				hostMark: 0,
				hostWasRunning: false,
				lastPressure: void 0,
				lastActivityAt: 0,
				/** Real account balance from the Host, or null when unavailable. */
				balance: null
			};

			let value = {
				active: false,
				sessionId: void 0,
				running: false,
				burning: false,
				usage: { miss: 0, hit: 0, write: 0, out: 0 },
				total: 0,
				cost: 0,
				today: 0,
				lastTurn: null,
				context: null,
				tier: { peak: false, switchAt: null, switchPeak: false },
				model: { kind: "flash", name: "V4.1 Flash" },
				balance: null,
				locale: "",
				settings
			};

			const bindingOf = () => {
				try {
					return uiSession.current.getSnapshot();
				} catch {
					return void 0;
				}
			};

			const statusOf = (sessionId) => {
				if (!sessionId) return void 0;
				try {
					return uiSession.sessionStatus.getSnapshot().get(sessionId);
				} catch {
					return void 0;
				}
			};

			const modelOf = (projection) => {
				const raw = typeof projection === "function" ? faceSnapshot(projection("modelSelection")) : void 0;
				const selection = raw ? (raw.next ?? raw.lastUsed) : void 0;
				const id = selection && selection.model ? String(selection.model) : "";
				return { id, kind: modelKind(id), name: PRICING[modelKind(id)].name };
			};

			/** Effective price per million tokens for one tier of one model. */
			const priceAt = (peak, kind) => {
				if (settings.pricingMode === "manual") {
					return {
						hit: settings.priceCacheRead,
						miss: settings.priceInput,
						write: settings.priceCacheWrite,
						out: settings.priceOutput
					};
				}
				const table = PRICING[kind] ?? PRICING.flash;
				const tier = peak ? table.peak : table.off;
				return { hit: tier.hit, miss: tier.miss, write: tier.miss, out: tier.out };
			};

			const costOf = (usage, price) =>
				(usage.miss * price.miss + usage.write * price.write + usage.hit * price.hit + usage.out * price.out) / 1e6;

			/**
			 * dsh-context's attribution, read from the `contextTimeline` projection.
			 *
			 * The Host folds the session log and publishes
			 * `cost: { [provider]: { [model]: { peak?, off? } } }`, each bucket holding
			 * `{ uncached, cacheRead, cacheWrite, output }` priced into the tier the
			 * request was actually billed in. That split is the one thing this side
			 * cannot reconstruct: running totals only say "these tokens exist", so the
			 * browser has to price each increment at whatever tier is current — which
			 * mis-prices every session that crosses 12:00, 14:00 or 18:00, and every
			 * session that switches model mid-way.
			 *
			 * Only the token attribution is taken from the Host. The money is still
			 * computed here with our own CNY table (the Host prices in USD).
			 *
			 * Known caveat: dsh-context buckets `peak`/`off` by weekday and time only
			 * (no Chinese statutory holidays), so on a weekday holiday its `peak`
			 * bucket is over-priced here. The day ledger is unaffected because
			 * recalc.mjs applies the holiday table itself.
			 */
			const hostCostOf = (costMap) => {
				if (!costMap || typeof costMap !== "object") return null;
				const usage = { miss: 0, hit: 0, write: 0, out: 0 };
				const models = [];
				let cost = 0;
				let any = false;
				for (const provider of Object.keys(costMap)) {
					const entries = costMap[provider];
					if (!entries || typeof entries !== "object") continue;
					for (const modelId of Object.keys(entries)) {
						const buckets = entries[modelId];
						if (!buckets || typeof buckets !== "object") continue;
						const kind = modelKind(modelId);
						let tokens = 0;
						for (const tierKey of ["peak", "off"]) {
							const bucket = buckets[tierKey];
							if (!bucket || typeof bucket !== "object") continue;
							const part = {
								miss: Number(bucket.uncached) || 0,
								hit: Number(bucket.cacheRead) || 0,
								write: Number(bucket.cacheWrite) || 0,
								out: Number(bucket.output) || 0
							};
							const sum = part.miss + part.hit + part.write + part.out;
							if (sum <= 0) continue;
							tokens += sum;
							cost += costOf(part, priceAt(tierKey === "peak", kind));
							usage.miss += part.miss;
							usage.hit += part.hit;
							usage.write += part.write;
							usage.out += part.out;
							any = true;
						}
						if (tokens > 0) models.push({ id: modelId, kind, tokens });
					}
				}
				if (!any) return null;
				return { usage, cost, models };
			};

			const account = (raw, kind) => {
				const now = Date.now();
				const tier = tierInfo(now);
				const price = priceAt(tier.peak, kind);

				if (raw.sessionId !== state.sessionId) {
					state.sessionId = raw.sessionId;
					state.prev = { ...raw.usage };
					state.baselineUsage = { ...raw.usage };
					state.baselinePeak = tier.peak;
					state.increment = 0;
					state.turnMark = 0;
					state.lastTurn = null;
					state.wasRunning = raw.running;
					state.lastPressure = void 0;
					state.lastActivityAt = raw.running ? now : 0;
					// An unpopulated frame is not an observation of zero tokens: leave the
					// session unanchored so the next real frame starts from its true totals.
					if (raw.usage.miss + raw.usage.hit + raw.usage.write + raw.usage.out === 0) {
						state.sessionId = null;
					}
					return;
				}

				const previous = state.prev ?? raw.usage;
				const delta = {
					miss: Math.max(0, raw.usage.miss - previous.miss),
					hit: Math.max(0, raw.usage.hit - previous.hit),
					write: Math.max(0, raw.usage.write - previous.write),
					out: Math.max(0, raw.usage.out - previous.out)
				};
				state.prev = { ...raw.usage };

				const spent = costOf(delta, price);
				if (spent > 0) {
					state.increment += spent;
					state.lastActivityAt = now;
				}

				if (raw.running && !state.wasRunning) {
					state.turnMark = state.increment;
					state.lastActivityAt = now;
				}
				if (!raw.running && state.wasRunning) state.lastTurn = Math.max(0, state.increment - state.turnMark);
				state.wasRunning = raw.running;
			};
			/**
			 * Host-attributed accounting, used while `contextTimeline.cost` covers the
			 * session. It only tracks the per-turn figure (`lastTurn`); "today" is owned
			 * by the Host ledger, never by this page.
			 */
			const accountHost = (sessionId, costNow, running) => {
				const now = Date.now();
				if (sessionId !== state.hostSessionId) {
					state.hostSessionId = sessionId;
					state.hostPrev = costNow;
					state.hostMark = costNow;
					state.hostWasRunning = running;
					state.lastActivityAt = running ? now : 0;
					state.increment = 0;
					return;
				}

				const delta = Math.max(0, costNow - state.hostPrev);
				state.hostPrev = costNow;
				if (delta > 0) state.lastActivityAt = now;

				if (running && !state.hostWasRunning) {
					state.hostMark = costNow;
					state.lastActivityAt = now;
				}
				if (!running && state.hostWasRunning) state.lastTurn = Math.max(0, costNow - state.hostMark);
				state.hostWasRunning = running;
			};

			/**
			 * Re-anchor the token-increment ledger after a Host-attributed stretch: the
			 * totals become the new baseline so the same tokens are never booked twice.
			 * Costs re-price like a fresh page load, which is the same trade-off the
			 * plugin already makes when it mounts mid-session.
			 */
			const reanchor = (usage) => {
				state.prev = { ...usage };
				state.baselineUsage = { ...usage };
				state.baselinePeak = tierInfo(Date.now()).peak;
				state.increment = 0;
				state.turnMark = 0;
				state.hostSessionId = void 0;
				state.hostWasRunning = false;
			};

			const build = () => {
				const now = Date.now();
				// The app's locale service is authoritative; `<html lang>` only mirrors it
				// once the locale plugin has booted, so it is a fallback, not the source.
				try {
					localeId = String(ctx.locale.getLocale().active || "");
				} catch {}
				const binding = bindingOf();
				const projection = binding && binding.keyedHooks ? binding.keyedHooks.projection : void 0;
				const sessionId = binding && binding.props ? binding.props.sessionId : void 0;
				const readable = typeof projection === "function";
				const rawUsage = readable ? faceSnapshot(projection("tokenUsage")) : void 0;
				const pressure = readable ? faceSnapshot(projection("contextPressure")) : void 0;
				const timeline = readable ? faceSnapshot(projection("contextTimeline")) : void 0;

				const tokenUsage = {
					miss: rawUsage?.uncachedInputTokens ?? 0,
					out: rawUsage?.outputTokens ?? 0,
					hit: rawUsage?.cacheReadTokens ?? 0,
					write: rawUsage?.cacheWriteTokens ?? 0
				};
				const tokenTotal = tokenUsage.miss + tokenUsage.out + tokenUsage.hit + tokenUsage.write;

				// Prefer the Host's tier attribution whenever it covers the whole session. A
				// fold that lags behind the live totals is ignored, otherwise the readout would
				// freeze while a long turn streams.
				const hostSplit = hostCostOf(timeline && timeline.cost);
				const hostTotal = hostSplit
					? hostSplit.usage.miss + hostSplit.usage.hit + hostSplit.usage.write + hostSplit.usage.out
					: 0;
				const useHost = Boolean(hostSplit) && hostTotal >= tokenTotal;

				const usage = useHost ? hostSplit.usage : tokenUsage;
				const total = usage.miss + usage.out + usage.hit + usage.write;
				const running = statusOf(sessionId)?.running === true;

				let model = modelOf(projection);
				if (useHost && hostSplit.models.length > 0) {
					// The Host knows which models actually billed; `modelSelection` only knows
					// what is selected now, which is wrong as soon as a session switches.
					const ranked = hostSplit.models.slice().sort((left, right) => right.tokens - left.tokens);
					model = {
						id: ranked[0].id,
						kind: ranked[0].kind,
						name: PRICING[ranked[0].kind].name + (ranked.length > 1 ? " +" + (ranked.length - 1) : "")
					};
				}

				const resolved = {
					active: Boolean(sessionId),
					sessionId,
					running,
					usage,
					total,
					model
				};

				if (useHost) {
					state.hostSeen = true;
					accountHost(sessionId, hostSplit.cost, running);
				} else if (hostSplit) {
					// The Host covers this Session but its fold is behind the live totals:
					// follow the Host figure and let the Host replay own the day ledger.
					state.hostSeen = true;
					state.prev = { ...tokenUsage };
					state.baselineUsage = { ...tokenUsage };
					state.baselinePeak = tierInfo(Date.now()).peak;
				} else {
					if (state.hostSeen) {
						state.hostSeen = false;
						reanchor(tokenUsage);
					}
					account({ ...resolved, usage: tokenUsage }, model.kind);
				}

				const tier = tierInfo(now);
				// History before this page mounted is priced at the tier it was first seen in;
				// every later increment was priced when it arrived.
				const baseline = state.baselineUsage ?? usage;
				const baselineCost = costOf(baseline, priceAt(state.baselinePeak, model.kind));
				const cost = useHost ? hostSplit.cost : baselineCost + state.increment;

				const used = pressure?.projectedTokens ?? pressure?.pressureTokens;
				const contextWindow = pressure?.contextWindow;
				const context =
					Number.isFinite(used) && Number.isFinite(contextWindow) && contextWindow > 0
						? { used, window: contextWindow }
						: null;

				rollDay();

				// A model request bumps `contextPressure`; a completed answer bumps the usage
				// totals. Either is evidence the turn is really talking to the model, as opposed
				// to running local tools. Silence for BURN_WINDOW_MS means "本机执行".
				const pressureKey = context ? context.used + "/" + context.window : "";
				if (pressureKey !== state.lastPressure) {
					state.lastPressure = pressureKey;
					if (running) state.lastActivityAt = now;
				}
				const burning = running && state.lastActivityAt > 0 && now - state.lastActivityAt < BURN_WINDOW_MS;

				return {
					...resolved,
					burning,
					cost,
					today: day.cost,
					lastTurn: state.lastTurn,
					context,
					tier,
					balance: state.balance,
					locale: localeId,
					settings
				};
			};

			const publish = () => {
				if (disposed) return;
				const next = build();
				const previous = value;
				if (
					previous.active === next.active &&
					previous.sessionId === next.sessionId &&
					previous.running === next.running &&
					previous.burning === next.burning &&
					previous.settings === next.settings &&
					previous.locale === next.locale &&
					previous.total === next.total &&
					previous.cost === next.cost &&
					previous.today === next.today &&
					previous.balance === next.balance &&
					previous.lastTurn === next.lastTurn &&
					previous.model.kind === next.model.kind &&
					previous.usage.miss === next.usage.miss &&
					previous.usage.hit === next.usage.hit &&
					previous.usage.write === next.usage.write &&
					previous.usage.out === next.usage.out &&
					previous.tier.peak === next.tier.peak &&
					(previous.context === next.context ||
						(previous.context !== null &&
							next.context !== null &&
							previous.context.used === next.context.used &&
							previous.context.window === next.context.window))
				)
					return;
				value = next;
				for (const listener of [...listeners]) {
					try {
						listener();
					} catch {}
				}
			};

			const resubscribe = () => {
				for (const off of subscriptions) {
					try {
						off();
					} catch {}
				}
				subscriptions = [];
				const binding = bindingOf();
				const projection = binding && binding.keyedHooks ? binding.keyedHooks.projection : void 0;
				if (typeof projection !== "function") return;
				for (const key of ["tokenUsage", "contextPressure", "modelSelection", "contextTimeline"]) {
					try {
						const face = projection(key);
						if (face && typeof face.subscribe === "function") subscriptions.push(face.subscribe(publish));
					} catch {}
				}
			};

			const offCurrent = uiSession.current.subscribe(() => {
				resubscribe();
				publish();
			});
			const offStatus = uiSession.sessionStatus.subscribe(publish);

			// Nothing may arrive for minutes while a local tool runs, so re-evaluate the
			// burn window on a slow beat instead of waiting for the next projection frame.
			const tick = setInterval(() => {
				if (!disposed && value.running) publish();
			}, 15000);

			/**
			 * Real wallet balance, straight from the Host account service.
			 *
			 * The Host owns the login grant, so the browser never sees a key: it asks
			 * `remote.account.getBalance` and gets `{status:'ready', value:[…], bonusWallets:[…]}`,
			 * `null` when signed out, or `{status:'failed'}` when the upstream call failed.
			 */
			const BALANCE_TTL_MS = 60000;
			let balanceAt = 0;
			let balanceBusy = false;

			const balanceMeta = () => ({
				version: "1.0.0",
				locale: String(localeId || "zh-CN"),
				timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60
			});

			const walletAmount = (list, currency) => {
				const hit = (Array.isArray(list) ? list : []).find((wallet) => wallet && wallet.currency === currency);
				const parsed = hit ? Number(hit.balance) : NaN;
				return Number.isFinite(parsed) ? parsed : 0;
			};

			const pullBalance = async (force) => {
				if (disposed || balanceBusy) return;
				if (!force && Date.now() - balanceAt < BALANCE_TTL_MS) return;
				const account = ctx.remote && ctx.remote.account;
				if (!account || typeof account.getBalance !== "function") return;
				balanceBusy = true;
				try {
					const result = await account.getBalance(balanceMeta());
					balanceAt = Date.now();
					const payload = result && result.ok ? result.value : null;
					if (payload && payload.status === "ready") {
						const wallets = Array.isArray(payload.value) ? payload.value : [];
						const currency = wallets.some((wallet) => wallet && wallet.currency === "CNY") ? "CNY" : "USD";
						state.balance = {
							currency,
							total: walletAmount(wallets, currency),
							granted: walletAmount(payload.bonusWallets, currency)
						};
					} else {
						// Signed out or upstream failure: drop the figure rather than film a stale one.
						state.balance = null;
					}
					publish();
				} catch {
					// Keep the previous figure; the next beat retries.
				} finally {
					balanceBusy = false;
				}
			};
			const balanceTimer = setInterval(() => pullBalance(false), BALANCE_TTL_MS);
			pullBalance(true);

			/**
			 * Durable daily ledger, Host-authoritative.
			 *
			 * The Host replays the Session logs through the same price table and owns
			 * `~/.dsh/dsh-token-float/ledger.json`; this page only polls it. "Today" is
			 * never accrued from page arithmetic: a missing or broken route leaves the
			 * last known Host figure (or 0) on screen instead of an estimate that can
			 * drift away from the real bill.
			 */
			const LEDGER_PULL_MS = 15000;

			const ledgerPull = async () => {
				try {
					const response = await fetch(LEDGER_ROUTE, { headers: { accept: "application/json" } });
					if (!response.ok) return;
					const payload = await response.json();
					// Only a Host that says it recomputed the day is authoritative: an older
					// Host answers 200 with the same shape but never refreshes the file, and
					// trusting it would freeze the readout at whatever was last written.
					if (!payload || payload.authoritative !== true) return;
					rollDay();
					const remote = payload.days ? Number(payload.days[day.date]) : NaN;
					if (Number.isFinite(remote) && Math.abs(remote - day.cost) > 1e-9) {
						// The Host replay is the durable record, so it also wins when it is
						// *lower*: that is how a page holding an inflated figure is repaired.
						day.cost = remote;
						writeJSON(DAY_KEY, day);
						publish();
					}
				} catch {}
			};
			const ledgerTimer = setInterval(ledgerPull, LEDGER_PULL_MS);
			ledgerPull();

			// The first build runs only once everything it calls is initialised.
			resubscribe();
			publish();

			return {
				getSnapshot: () => value,
				subscribe: (listener) => {
					listeners.add(listener);
					return () => listeners.delete(listener);
				},
				refresh: publish,
				updateSettings: (patch) => writeSettings(patch),
				dispose: () => {
					disposed = true;
					clearInterval(tick);
					clearInterval(balanceTimer);
					clearInterval(ledgerTimer);
					offSettings();
					offCurrent();
					offStatus();
					for (const off of subscriptions) {
						try {
							off();
						} catch {}
					}
					subscriptions = [];
					listeners.clear();
				}
			};
		}

		function useMeter(meter) {
			return useSyncExternalStore(
				useCallback((listener) => meter.subscribe(listener), [meter]),
				useCallback(() => meter.getSnapshot(), [meter])
			);
		}

		const dim = "var(--dsw-alias-label-secondary, rgba(110,110,120,0.9))";
		const strong = "var(--dsw-alias-label-primary, inherit)";
		const accent = "var(--dsw-alias-state-business-primary, #2563eb)";
		const hairline = "var(--dsw-alias-border-l3, rgba(0,0,0,0.08))";
		/** Shown in place of the usual accent when the account is nearly out of money. */
		const danger = "var(--dsw-alias-state-danger-primary, #e5484d)";
		/** Balance (in the wallet's own currency) at or below which the row warns. */
		const LOW_BALANCE = 1;

		function meterRow(label, value, money, bold, alert) {
			return h(
				"div",
				{
					key: label,
					style: {
						display: "flex",
						alignItems: "baseline",
						justifyContent: "space-between",
						gap: 8,
						fontSize: 10,
						lineHeight: "15px",
						color: dim,
						fontWeight: bold ? 600 : 400
					}
				},
				h("span", { style: { whiteSpace: "nowrap", flex: "0 0 auto", opacity: bold ? 1 : 0.86 } }, label),
				h(
					"span",
					{
						style: {
							color: alert ? danger : strong,
							fontWeight: alert ? 600 : undefined,
							fontVariantNumeric: "tabular-nums",
							whiteSpace: "nowrap",
							overflow: "hidden",
							textOverflow: "ellipsis",
							textAlign: "right",
							flex: "1 1 auto",
							minWidth: 0
						}
					},
					[value, money]
						.filter((part) => typeof part === "string" && part.length > 0)
						.join(" · ")
				)
			);
		}

		function numberField(meter, settings, key, label) {
			return h(
				"label",
				{
					key: key,
					style: {
						display: "flex",
						alignItems: "center",
						justifyContent: "space-between",
						gap: 6,
						fontSize: 10,
						color: dim
					}
				},
				h("span", null, label),
				h("input", {
					type: "number",
					min: 0,
					step: "0.01",
					value: settings[key],
					onChange: (event) => {
						const next = Number(event.target.value);
						meter.updateSettings({ [key]: Number.isFinite(next) && next >= 0 ? next : 0 });
					},
					style: {
						width: 62,
						padding: "1px 4px",
						fontSize: 10,
						textAlign: "right",
						color: strong,
						background: "transparent",
						border: "1px solid " + hairline,
						borderRadius: 4
					}
				})
			);
		}

		/**
		 * The plugin's own page under Settings → Plugins → dsh-token-float.
		 *
		 * Same settings document as the sidebar row, so a price edited here shows up
		 * there immediately (and vice versa) without a reload.
		 */
		function PluginConfig(props) {
			const [, bump] = React.useState(0);
			React.useEffect(() => subscribeSettings(() => bump((n) => n + 1)), []);
			React.useEffect(() => subscribePoor(() => bump((n) => n + 1)), []);

			if (props && props.view === "summary") return h("span", null, t_row("configSummary"));

			const settings = readSettings();
			const manual = settings.pricingMode === "manual";
			const inputStyle = {
				width: 96,
				padding: "4px 8px",
				fontSize: 12,
				color: strong,
				background: "transparent",
				border: "1px solid " + hairline,
				borderRadius: 6,
				fontVariantNumeric: "tabular-nums"
			};

			const line = (key, label, control) =>
				h(
					"div",
					{ key: key, style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, padding: "9px 0", borderBottom: "1px solid " + hairline } },
					h("div", { style: { fontSize: 13, color: strong } }, label),
					control
				);

			const priceField = (key) =>
				h("input", {
					type: "number",
					min: 0,
					step: "0.01",
					value: String(settings[key]),
					onChange: (event) => {
						const next = Number(event.target.value);
						writeSettings({ [key]: Number.isFinite(next) && next >= 0 ? next : 0 });
					},
					style: inputStyle
				});

			const modes = [
				{ id: "auto", label: t_row("auto") },
				{ id: "manual", label: t_row("manual") }
			];

			return h(
				"div",
				{ style: { display: "flex", flexDirection: "column" } },
				line(
					"pricing",
					t_row("configPricing"),
					h(
						"div",
						{ style: { display: "inline-flex", gap: 6 } },
						modes.map((mode) =>
							h(
								"button",
								{
									key: mode.id,
									type: "button",
									onClick: () => writeSettings({ pricingMode: mode.id }),
									style: {
										fontSize: 12,
										padding: "4px 12px",
										borderRadius: 6,
										cursor: "pointer",
										border: "1px solid " + (settings.pricingMode === mode.id ? accent : hairline),
										background: settings.pricingMode === mode.id ? accent : "transparent",
										color: settings.pricingMode === mode.id ? "#fff" : strong
									}
								},
								mode.label
							)
						)
					)
				),
				manual ? line("priceInput", t_row("priceInput"), priceField("priceInput")) : null,
				manual ? line("priceCacheRead", t_row("priceCacheRead"), priceField("priceCacheRead")) : null,
				manual ? line("priceCacheWrite", t_row("priceCacheWrite"), priceField("priceCacheWrite")) : null,
				manual ? line("priceOutput", t_row("priceOutput"), priceField("priceOutput")) : null,
				manual
					? line(
							"currency",
							t_row("configCurrency"),
							h(
								"select",
								{
									value: settings.currency,
									onChange: (event) => writeSettings({ currency: event.target.value }),
									style: inputStyle
								},
								h("option", { value: "\u00a5" }, "\u00a5 CNY"),
								h("option", { value: "$" }, "$ USD")
							)
						)
					: null,
				line(
					"expanded",
					t_row("configExpanded"),
					h("input", {
						type: "checkbox",
						checked: settings.expanded,
						onChange: (event) => writeSettings({ expanded: event.target.checked })
					})
				),
				line(
					"poorMode",
					t_row("configPoorMode"),
					h(
						"div",
						{ style: { display: "inline-flex", alignItems: "center", gap: 8 } },
						h("span", { style: { fontSize: 11, color: dim } }, poorStatusText()),
						h("input", {
							type: "checkbox",
							checked: poorState.enabled,
							onChange: (event) => setPoorEnabled(event.target.checked)
						})
					)
				),
				h("div", { style: { fontSize: 11, color: dim, lineHeight: 1.5, marginTop: 8 } }, t_row("configPoorNote")),
				h(
					"div",
					{ style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, marginTop: 14 } },
					h("span", { style: { fontSize: 11, color: dim, lineHeight: 1.5 } }, t_row("configNote")),
					h(
						"button",
						{
							type: "button",
							onClick: () => writeSettings({ ...DEFAULT_SETTINGS }),
							style: {
								flex: "0 0 auto",
								fontSize: 12,
								padding: "4px 10px",
								borderRadius: 6,
								cursor: "pointer",
								border: "1px solid " + hairline,
								background: "transparent",
								color: accent
							}
						},
						t_row("configReset")
					)
				)
			);
		}

		/** The pinned readout in the sidebar foot, directly above the account row. */
		function TokenRow({ meter, wide }) {
			const snapshot = useMeter(meter);
			const settings = snapshot.settings;
			const poor = useSyncExternalStore(subscribePoor, () => poorState);

			React.useEffect(() => {
				if (!poor.loaded) pullPoor();
			}, [poor.loaded]);

			const toggle = useCallback(() => {
				meter.updateSettings({ expanded: !meter.getSnapshot().settings.expanded });
			}, [meter]);

			const poorOn = poor.enabled === true;
			const poorRow = h(
				"div",
				{
					"data-dsh-token-float": "poor",
					style: {
						display: "flex",
						alignItems: "center",
						justifyContent: wide === false ? "center" : "space-between",
						gap: 6,
						minWidth: 0,
						marginTop: 4,
						paddingTop: wide === false ? 0 : 4,
						borderTop: wide === false ? "none" : "1px solid " + hairline
					}
				},
				wide === false
					? null
					: h(
							"span",
							{ style: { display: "flex", alignItems: "center", gap: 5, minWidth: 0 } },
							h(
								"span",
								{
									style: {
										fontSize: 10,
										lineHeight: "15px",
										color: dim,
										whiteSpace: "nowrap"
									}
								},
								t_row("poorSwitch")
							),
							h(
								"span",
								{
									style: {
										fontSize: 10,
										lineHeight: "15px",
										color: poorOn ? accent : dim,
										whiteSpace: "nowrap",
										overflow: "hidden",
										textOverflow: "ellipsis"
									}
								},
								poorStatusText()
							)
						),
				h(
					"button",
					{
						type: "button",
						role: "switch",
						"aria-checked": poorOn,
						"aria-label": t_row("poorSwitch"),
						title: t_row("poorSwitchTitle"),
						onClick: (event) => {
							event.stopPropagation();
							setPoorEnabled(!poorOn);
						},
						style: {
							display: "inline-flex",
							alignItems: "center",
							flex: "0 0 auto",
							width: 28,
							height: 16,
							padding: 2,
							boxSizing: "border-box",
							border: "none",
							borderRadius: 999,
							background: poorOn ? accent : "var(--dsw-alias-border-l2, rgba(120,120,130,0.35))",
							cursor: "pointer",
							transition: "background .15s ease"
						}
					},
					h("span", {
						style: {
							display: "block",
							width: 12,
							height: 12,
							borderRadius: "50%",
							background: "#ffffff",
							boxShadow: "0 1px 2px rgba(0,0,0,0.25)",
							transform: poorOn ? "translateX(12px)" : "translateX(0)",
							transition: "transform .15s ease"
						}
					})
				)
			);

			if (!snapshot.active) {
				return h(
					"div",
					{
						style: {
							width: "100%",
							minWidth: 0,
							boxSizing: "border-box",
							padding: wide === false ? "4px 2px" : "6px 8px",
							borderRadius: "var(--dsw-radius-md, 8px)",
							color: strong,
							lineHeight: "16px"
						}
					},
					poorRow
				);
			}

			const currency = settings.pricingMode === "manual" ? settings.currency : "\u00a5";
			const wallet = snapshot.balance && snapshot.balance.currency === "USD" ? "$" : "\u00a5";
			const money = formatMoney(snapshot.cost, currency);
			// Wallet balance is the one number the user cannot fix from inside the app,
			// so it gets a warning badge on the collapsed row instead of hiding in the detail.
			const balanceValue = snapshot.balance ? Number(snapshot.balance.total) : NaN;
			const lowBalance = Number.isFinite(balanceValue) && balanceValue < LOW_BALANCE;
			const balanceText = snapshot.balance ? formatMoney(balanceValue, wallet) : "";
			const expanded = settings.expanded;
			const showDetail = expanded && wide !== false;
			const price = snapshot.tier.peak ? t_row("peakLabel") : t_row("offLabel");
			const countdown = formatDuration(snapshot.tier.switchAt);
			const switchLabel = snapshot.tier.switchPeak ? t_row("toPeak") : t_row("toOff");

			const head = h(
				"div",
				{
					role: "button",
					tabIndex: 0,
					title: snapshot.balance
						? t_row("balance") + " " + balanceText + (lowBalance ? " · " + t_row("lowBalance") : "")
						: t_row("title"),
					onClick: toggle,
					onKeyDown: (event) => {
						if (event.key === "Enter" || event.key === " ") {
							event.preventDefault();
							toggle();
						}
					},
					style: {
						display: "flex",
						alignItems: "center",
						justifyContent: "space-between",
						gap: 8,
						minWidth: 0,
						cursor: "pointer",
						userSelect: "none"
					}
				},
				h(
					"span",
					{ style: { display: "flex", alignItems: "center", gap: 6, minWidth: 0, color: dim } },
					h("span", {
						className: snapshot.burning ? "dsh-tf-dot dsh-tf-dot-on" : "dsh-tf-dot",
						style: {
							width: 7,
							height: 7,
							borderRadius: "50%",
							flex: "0 0 auto",
							boxSizing: "border-box",
							background: snapshot.burning ? accent : snapshot.running ? dim : "transparent",
							border: snapshot.burning || snapshot.running ? "none" : "1px solid " + dim
						}
					}),
					h(
						"span",
						{
							style: {
								fontSize: 11,
								whiteSpace: "nowrap",
								overflow: "hidden",
								textOverflow: "ellipsis",
								color: snapshot.burning ? accent : dim,
								fontWeight: snapshot.burning ? 600 : 400
							}
						},
						snapshot.running
							? snapshot.burning
								? t_row("running")
								: t_row("local")
							: wide === false
								? ""
								: t_row("idle")
					)
				),
				h(
					"span",
					{
						style: {
							display: "flex",
							alignItems: "baseline",
							gap: 4,
							fontVariantNumeric: "tabular-nums",
							whiteSpace: "nowrap"
						}
					},
					wide === false
						? null
						: h("span", { style: { fontSize: 10, color: dim } }, formatTokens(snapshot.total)),
					h("span", { style: { fontSize: 11, fontWeight: 600, color: accent } }, money),
					lowBalance
						? h(
								"span",
								{
									style: {
										fontSize: 9,
										fontWeight: 700,
										lineHeight: "13px",
										color: "#fff",
										background: danger,
										borderRadius: 3,
										padding: "0 3px",
										flex: "0 0 auto"
									}
								},
								"!"
							)
						: null
				)
			);

			const detail = showDetail
				? h(
						"div",
						{
							"data-dsh-token-float": "detail",
							style: { marginTop: 4, borderTop: "1px solid " + hairline, paddingTop: 4 }
						},
						h(
							"div",
							{
								style: {
									display: "flex",
									justifyContent: "space-between",
									alignItems: "center",
									fontSize: 10,
									lineHeight: "15px",
									color: dim,
									marginBottom: 2
								}
							},
							h("span", null, t_row("session")),
							h(
								"span",
								{ style: { color: snapshot.burning ? accent : dim, fontWeight: snapshot.burning ? 600 : 400 } },
								snapshot.running ? (snapshot.burning ? t_row("running") : t_row("local")) : t_row("idle")
							)
						),
						meterRow(t_row("rowInput"), formatTokens(snapshot.usage.miss), formatMoney((snapshot.usage.miss * priceMiss(snapshot, settings)) / 1e6, currency)),
						meterRow(
							t_row("rowCacheRead"),
							formatTokens(snapshot.usage.hit),
							formatMoney((snapshot.usage.hit * priceHit(snapshot, settings)) / 1e6, currency)
						),
						meterRow(
							t_row("rowCacheWrite"),
							formatTokens(snapshot.usage.write),
							formatMoney((snapshot.usage.write * priceMiss(snapshot, settings)) / 1e6, currency)
						),
						meterRow(
							t_row("rowOutput"),
							formatTokens(snapshot.usage.out),
							formatMoney((snapshot.usage.out * priceOut(snapshot, settings)) / 1e6, currency)
						),
						meterRow(t_row("total"), formatTokens(snapshot.total), money, true),
						meterRow(t_row("today"), "", formatMoney(snapshot.today, currency)),
						snapshot.balance
							? meterRow(
									t_row("balance"),
									snapshot.balance.granted > 0
										? t_row("bonus") + " " + formatMoney(snapshot.balance.granted, wallet)
										: "",
									formatMoney(snapshot.balance.total, wallet),
									true,
									lowBalance
								)
							: null,
						snapshot.lastTurn === null
							? null
							: meterRow(t_row("lastTurn"), "", formatMoney(snapshot.lastTurn, currency)),
						snapshot.context ? contextLine(snapshot) : null,
						h(
							"div",
							{
								style: {
									display: "flex",
									justifyContent: "space-between",
									alignItems: "baseline",
									gap: 10,
									fontSize: 10,
									lineHeight: "15px",
									color: dim
								}
							},
							h("span", { style: { whiteSpace: "nowrap", flex: "0 0 auto", opacity: 0.86 } }, t_row("peak")),
							h(
								"span",
								{
									style: {
										fontVariantNumeric: "tabular-nums",
										whiteSpace: "normal",
										wordBreak: "break-word",
										textAlign: "right",
										flex: "1 1 auto",
										minWidth: 0,
										lineHeight: "16px"
									}
								},
								(countdown ? price + " · " + switchLabel + " " + countdown : price) +
									" · " +
									snapshot.model.name
							)
						),
						settings.pricingOpen ? pricingBlock(meter, snapshot, settings, currency) : null,
						h(
							"div",
							{
								style: {
									display: "flex",
									justifyContent: "space-between",
									alignItems: "center",
									marginTop: 4
								}
							},
							h(
								"button",
								{
									type: "button",
									onClick: (event) => {
										event.stopPropagation();
										meter.updateSettings({ pricingOpen: !meter.getSnapshot().settings.pricingOpen });
									},
									style: {
										border: "none",
										background: "transparent",
										color: accent,
										fontSize: 11,
										cursor: "pointer",
										padding: 0
									}
								},
								t_row("pricing")
							),
							h("span", { style: { fontSize: 10, color: dim, opacity: 0.8 } }, t_row("note"))
						)
					)
				: null;

			return h(
				"div",
				{
					style: {
						width: "100%",
						minWidth: 0,
						boxSizing: "border-box",
						padding: wide === false ? "4px 2px" : "6px 8px",
						borderRadius: "var(--dsw-radius-md, 8px)",
						color: strong,
						lineHeight: "16px"
					}
				},
				head,
				detail,
				poorRow
			);
		}

		/** Invisible Session-scoped helper: wraps the Session composer shell's submit. */
		function PoorSubmitGate({ sessionId, attach }) {
			React.useEffect(() => {
				if (typeof attach !== "function") return undefined;
				try {
					return attach(sessionId);
				} catch {
					return undefined;
				}
			}, [sessionId, attach]);
			return null;
		}

		/** Frame-wide dialog shown when a peak-hours send needs the user's consent. */
		function PoorConfirmDialog() {
			const state = useSyncExternalStore(subscribePoorConfirm, () => poorConfirmState);
			const dialogRef = React.useRef(null);
			const cancelRef = React.useRef(null);
			const sendRef = React.useRef(null);
			const previousFocus = React.useRef(null);
			const open = state.open;

			React.useEffect(() => {
				if (!open) return undefined;
				try {
					previousFocus.current = document.activeElement;
				} catch {
					previousFocus.current = null;
				}
				const focusTimer = window.setTimeout(() => {
					try {
						const target = cancelRef.current || dialogRef.current;
						if (target && typeof target.focus === "function") target.focus();
					} catch {}
				}, 0);
				const onKeyDown = (event) => {
					if (event.key === "Escape") {
						event.preventDefault();
						event.stopPropagation();
						cancelPoorSend();
						return;
					}
					if (event.key !== "Tab") return;
					const root = dialogRef.current;
					if (!root || typeof root.querySelectorAll !== "function") return;
					const focusable = Array.from(
						root.querySelectorAll(
							"button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex='-1'])"
						)
					);
					if (focusable.length === 0) {
						event.preventDefault();
						return;
					}
					const first = focusable[0];
					const last = focusable[focusable.length - 1];
					const active = document.activeElement;
					const inside = root.contains && active ? root.contains(active) : false;
					if (event.shiftKey) {
						if (active === first || !inside) {
							event.preventDefault();
							last.focus();
						}
					} else if (active === last || !inside) {
						event.preventDefault();
						first.focus();
					}
				};
				document.addEventListener("keydown", onKeyDown, true);
				return () => {
					window.clearTimeout(focusTimer);
					document.removeEventListener("keydown", onKeyDown, true);
					try {
						const prev = previousFocus.current;
						if (prev && typeof prev.focus === "function") prev.focus();
					} catch {}
				};
			}, [open]);

			if (!open) return null;

			const tier = tierInfo(Date.now());
			const countdown = formatDuration(tier.switchAt);
			const tierLine = tier.peak
				? t_row("peakLabel") + (countdown ? " · " + t_row("peakDialogToOff") + " " + countdown : "")
				: t_row("peakDialogOff");
			const sending = state.phase === "sending";
			const buttonBase = {
				borderRadius: "var(--dsw-radius-md, 8px)",
				fontSize: 13,
				lineHeight: "20px",
				padding: "6px 14px",
				cursor: sending ? "default" : "pointer",
				fontFamily: "inherit"
			};

			return h(
				"div",
				{
					"data-dsh-token-float": "peak-confirm",
					style: {
						position: "fixed",
						inset: 0,
						zIndex: 1000,
						pointerEvents: "auto",
						display: "flex",
						alignItems: "center",
						justifyContent: "center",
						padding: "max(24px, var(--dsh-frame-overlay-top, 24px)) 24px",
						boxSizing: "border-box"
					}
				},
				h("div", {
					"aria-hidden": true,
					style: {
						position: "absolute",
						inset: 0,
						background: "var(--dsw-alias-bg-mask-1, rgba(0,0,0,0.45))",
						backdropFilter: "var(--dsw-mask-blur, blur(4px))"
					},
					onClick: cancelPoorSend
				}),
				h(
					"div",
					{
						ref: dialogRef,
						role: "dialog",
						"aria-modal": "true",
						"aria-labelledby": "dsh-tf-peak-title",
						tabIndex: -1,
						style: {
							position: "relative",
							display: "flex",
							flexDirection: "column",
							gap: 20,
							width: "min(380px, 100%)",
							maxWidth: "100%",
							boxSizing: "border-box",
							padding: "20px 0",
							borderRadius: "var(--dsw-radius-panel, 12px)",
							background: "var(--dsw-alias-bg-layer-2, #ffffff)",
							color: strong,
							boxShadow: "var(--dsw-elevation-prominent, 0 12px 40px rgba(0,0,0,0.28))",
							outline: "none"
						}
					},
					h(
						"div",
						{ style: { padding: "0 24px" } },
						h(
							"h2",
							{
								id: "dsh-tf-peak-title",
								style: { margin: 0, fontSize: 16, lineHeight: "24px", fontWeight: 500, color: strong }
							},
							t_row("peakDialogTitle")
						)
					),
					h(
						"div",
						{
							style: {
								padding: "0 24px",
								display: "flex",
								flexDirection: "column",
								gap: 8,
								fontSize: 13,
								lineHeight: "20px",
								color: dim
							}
						},
						h("p", { style: { margin: 0 } }, t_row("peakDialogBody")),
						h("p", { style: { margin: 0, fontSize: 12, color: dim } }, tierLine),
						state.error
							? h(
									"p",
									{
										role: "alert",
										style: { margin: 0, fontSize: 12, lineHeight: "18px", color: danger }
									},
									t_row("peakDialogError") + state.error
								)
							: null
					),
					h(
						"div",
						{
							style: {
								display: "flex",
								justifyContent: "flex-end",
								gap: 8,
								padding: "0 24px"
							}
						},
						h(
							"button",
							{
								ref: cancelRef,
								type: "button",
								disabled: sending,
								onClick: cancelPoorSend,
								style: {
									...buttonBase,
									border: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,0.12))",
									background: "transparent",
									color: strong,
									opacity: sending ? 0.5 : 1
								}
							},
							t_row("peakDialogCancel")
						),
						h(
							"button",
							{
								ref: sendRef,
								type: "button",
								disabled: sending,
								onClick: confirmPoorSend,
								style: {
									...buttonBase,
									border: "none",
									background: accent,
									color: "#ffffff",
									fontWeight: 500,
									opacity: sending ? 0.65 : 1
								}
							},
							sending ? t_row("peakDialogSending") : t_row("peakDialogSend")
						)
					)
				)
			);
		}

		/** Effective unit prices, mirroring the meter's own resolution (display only). */
		function table(snapshot) {
			const entry = PRICING[snapshot.model.kind] ?? PRICING.flash;
			const tier = snapshot.tier.peak ? entry.peak : entry.off;
			return { hit: tier.hit, miss: tier.miss, out: tier.out };
		}

		function priceMiss(snapshot, settings) {
			return settings.pricingMode === "manual" ? settings.priceInput : table(snapshot).miss;
		}

		function priceHit(snapshot, settings) {
			return settings.pricingMode === "manual" ? settings.priceCacheRead : table(snapshot).hit;
		}

		function priceOut(snapshot, settings) {
			return settings.pricingMode === "manual" ? settings.priceOutput : table(snapshot).out;
		}

		function pricingBlock(meter, snapshot, settings, currency) {
			const manual = settings.pricingMode === "manual";
			const unit = table(snapshot);
			return h(
				"div",
				{
					style: {
						marginTop: 6,
						padding: "6px 8px",
						borderRadius: 6,
						background: "var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,0.03))"
					}
				},
				h(
					"div",
					{ style: { fontSize: 9, color: dim, marginBottom: 4 } },
					manual ? t_row("manualHint") : t_row("pricingHint")
				),
				manual
					? h(
							"div",
							{ style: { display: "flex", flexDirection: "column", gap: 2 } },
							numberField(meter, settings, "priceInput", t_row("priceInput")),
							numberField(meter, settings, "priceCacheRead", t_row("priceCacheRead")),
							numberField(meter, settings, "priceCacheWrite", t_row("priceCacheWrite")),
							numberField(meter, settings, "priceOutput", t_row("priceOutput")),
							h(
								"div",
								{ style: { display: "flex", justifyContent: "space-between", marginTop: 2 } },
								h(
									"select",
									{
										value: settings.currency,
										onChange: (event) => meter.updateSettings({ currency: event.target.value }),
										style: {
											fontSize: 10,
											color: strong,
											background: "transparent",
											border: "1px solid " + hairline,
											borderRadius: 4
										}
									},
									h("option", { value: "\u00a5" }, "\u00a5 CNY"),
									h("option", { value: "$" }, "$ USD")
								),
								h(
									"button",
									{
										type: "button",
										onClick: (event) => {
											event.stopPropagation();
											meter.updateSettings({ pricingMode: "auto", pricingOpen: false });
										},
										style: {
											border: "none",
											background: "transparent",
											color: accent,
											fontSize: 10,
											cursor: "pointer",
											padding: 0
										}
									},
									t_row("useAuto")
								)
							)
						)
					: h(
							"div",
							null,
							h(
								"div",
								{ style: { fontSize: 10, color: strong, fontVariantNumeric: "tabular-nums" } },
								snapshot.model.name +
									" · " +
									(snapshot.tier.peak ? t_row("peakLabel") : t_row("offLabel")) +
									" · " +
									t_row("priceInput") +
									" " +
									currency +
									unit.miss +
									" / " +
									t_row("priceCacheRead") +
									" " +
									currency +
									unit.hit +
									" / " +
									t_row("priceOutput") +
									" " +
									currency +
									unit.out
							),
							h(
								"button",
								{
									type: "button",
									onClick: (event) => {
										event.stopPropagation();
										meter.updateSettings({ pricingMode: "manual" });
									},
									style: {
										marginTop: 4,
										border: "none",
										background: "transparent",
										color: accent,
										fontSize: 10,
										cursor: "pointer",
										padding: 0
									}
								},
								t_row("useManual")
							)
						)
			);
		}

		function contextLine(snapshot) {
			const percent = formatPercent(snapshot.context.used, snapshot.context.window);
			return h(
				"div",
				{
					style: {
						display: "flex",
						justifyContent: "space-between",
						alignItems: "baseline",
						gap: 10,
						fontSize: 11,
						lineHeight: "18px",
						color: dim
					}
				},
				h("span", { style: { whiteSpace: "nowrap", flex: "0 0 auto", opacity: 0.86 } }, t_row("context")),
				h(
					"span",
					{
						style: {
							color: strong,
							fontVariantNumeric: "tabular-nums",
							whiteSpace: "nowrap",
							textAlign: "right",
							flex: "1 1 auto",
							minWidth: 0
						}
					},
					(percent ? percent + " · " : "") +
						formatTokens(snapshot.context.used) +
						"/" +
						formatTokens(snapshot.context.window)
				)
			);
		}

		const inject = ["slots", "locale", "uiSession", "uiSession.sessionStatus", "remote", "remote.account"];

		function apply(ctx) {
			try {
				// Sweep the leftovers an earlier diagnostic build appended to <body>.
				document.getElementById("tf-diag")?.remove();
				for (const node of document.querySelectorAll("body > pre, body > div")) {
					if (node.hasAttribute("data-dsh-token-float")) continue;
					const text = typeof node.textContent === "string" ? node.textContent : "";
					if (text.startsWith("[token-float]") || text === "TF-loaded") node.remove();
				}
			} catch {}
			try {
				// One shared sheet: the "consuming tokens" dot breathes while a turn runs.
				if (!document.getElementById("dsh-token-float-style")) {
					const style = document.createElement("style");
					style.id = "dsh-token-float-style";
					style.textContent =
						"@keyframes dsh-tf-pulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.55);opacity:.35}}" +
						".dsh-tf-dot{display:inline-block}.dsh-tf-dot-on{animation:dsh-tf-pulse 1.3s ease-in-out infinite}";
					document.head.appendChild(style);
				}
			} catch {}
			try {
				ctx.effect(
					() =>
						ctx.locale.register(NS, {
							zh,
							en
						}),
					"token-float: dictionaries"
				);
				const meter = createMeter(ctx);
				ctx.effect(
					() => {
						const offLocale = ctx.locale.subscribe(() => meter.refresh());
						return () => {
							offLocale();
							meter.dispose();
						};
					},
					"token-float: meter lifetime"
				);
				ctx.slots.inject("sidebar.footer.action", () =>
					ctx.slots.register(
						{
							name: "sidebar.footer.action",
							id: "token-float",
							inject: () => ({ meter })
						},
						TokenRow
					)
				);
				// Settings → Plugins → this package. `plugins.bundle.config` is a KEYED slot:
				// the key is the bundle's package name and the `id` field must stay unset —
				// giving it an `id` makes the whole web entry fail to boot.
				ctx.slots.inject("plugins.bundle.config", () =>
					ctx.slots.register(
						{
							name: "plugins.bundle.config",
							key: PKG_NAME,
							locale: NS,
							label: () => t_row("title")
						},
						PluginConfig
					)
				);
			} catch (error) {
				// A broken meter must never take the sidebar down with it.
				try {
					console.error("[token-float]", error);
				} catch {}
			}
			try {
				// Poor mode: mirror the Host switch, wrap each Session composer's submit,
				// and show the peak-hours confirmation dialog through the frame overlay.
				ctx.effect(() => {
					const timer = window.setInterval(pullPoor, 15000);
					pullPoor();
					return () => window.clearInterval(timer);
				}, "token-float: poor mode status");
				ctx.inject(["slots", "conversation", "sessions"], (scope) => {
					const conversation = scope.get("conversation");
					const sessions = scope.get("sessions");
					if (!conversation || !conversation.input || !sessions || typeof sessions.binding !== "function") return;
					const attach = (sessionId) => {
						if (!sessionId) return undefined;
						let binding;
						try {
							binding = sessions.binding(sessionId);
						} catch {
							return undefined;
						}
						if (!binding) return undefined;
						let shell;
						try {
							shell = conversation.input.for(binding.ctx);
						} catch {
							return undefined;
						}
						if (!shell || typeof shell.submit !== "function") return undefined;
						const original = shell.submit;
						const wrapped = function (...args) {
							return poorSubmitGate(sessionId, shell, original, args);
						};
						shell.submit = wrapped;
						return () => {
							if (shell.submit === wrapped) shell.submit = original;
						};
					};
					scope.slots.inject("conversation.input.left", () =>
						scope.slots.register(
							{
								name: "conversation.input.left",
								id: "token-float-poor-gate",
								inject: () => ({ attach })
							},
							PoorSubmitGate
						)
					);
					scope.slots.inject("shell.overlay", () =>
						scope.slots.register(
							{
								name: "shell.overlay",
								id: "token-float-poor-confirm"
							},
							PoorConfirmDialog
						)
					);
				});
			} catch (error) {
				try {
					console.error("[token-float] poor-mode", error);
				} catch {}
			}
		}

		exports.apply = apply;
		exports.inject = inject;
		exports.name = "token-float";
		return module.exports;
	}
});
