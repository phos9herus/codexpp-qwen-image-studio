codexPlus.extension((ctx) => {
  const EXT_ID = "qwen-image-studio";
  const STYLE_ID = `codex-plus-ext-${EXT_ID}-style`;
  const PANEL_ID = `codex-plus-ext-${EXT_ID}-panel`;
  const PLUS_ITEM_ID = `codex-plus-ext-${EXT_ID}-plus-item`;
  const PAGE_SIZE_PRESETS = [
    { value: "auto", label: "自动（模型推荐）", size: "" },
    { value: "1:1-1024", label: "1:1 · 1024 × 1024", size: "1024*1024" },
    { value: "1:1-2048", label: "1:1 · 2048 × 2048", size: "2048*2048" },
    { value: "16:9-2k", label: "16:9 · 2688 × 1536", size: "2688*1536" },
    { value: "9:16-2k", label: "9:16 · 1536 × 2688", size: "1536*2688" },
    { value: "4:3-2k", label: "4:3 · 2368 × 1728", size: "2368*1728" },
    { value: "3:4-2k", label: "3:4 · 1728 × 2368", size: "1728*2368" },
    { value: "16:9-hd", label: "16:9 · 1920 × 1080", size: "1920*1080" },
    { value: "9:16-hd", label: "9:16 · 1080 × 1920", size: "1080*1920" },
    { value: "custom", label: "自定义尺寸", size: "" },
  ];
  const MODELS = [
    {
      id: "qwen-image-3.5",
      family: "3.5",
      name: "3.5",
      badge: "默认",
      description: "生编一体，支持最多 10 张参考图、透明 PNG 与持续编辑",
      maxImages: 10,
      negativePrompt: false,
      promptExtendMode: true,
      defaultPromptExtendMode: "agent",
      agentInEdit: true,
      thinking: true,
      forceRgba: true,
      consistentEdit: true,
    },
    {
      id: "qwen-image-3.0-pro",
      family: "3.0",
      name: "3.0 Pro",
      badge: "旗舰",
      description: "旗舰效果，文字渲染与真实质感最强",
      maxImages: 3,
      negativePrompt: true,
      promptExtendMode: true,
      thinking: true,
    },
    {
      id: "qwen-image-3.0",
      family: "3.0",
      name: "3.0",
      badge: "均衡",
      description: "兼顾质量与速度的标准版",
      maxImages: 3,
      negativePrompt: true,
      promptExtendMode: true,
      thinking: true,
    },
    {
      id: "qwen-image-2.1-pro",
      family: "2.1",
      name: "2.1 Pro",
      badge: "均衡",
      description: "质量、速度与成本均衡，最多 10 张参考图",
      maxImages: 10,
      negativePrompt: false,
      promptExtendMode: true,
      thinking: true,
    },
    {
      id: "qwen-image-2.1-turbo",
      family: "2.1",
      name: "2.1 Turbo",
      badge: "性价比",
      description: "响应快、成本低，最多 10 张参考图",
      maxImages: 10,
      negativePrompt: false,
      promptExtendMode: true,
      thinking: true,
    },
    {
      id: "qwen-image-2.0-pro",
      family: "2.0",
      name: "2.0 Pro",
      badge: "",
      description: "2.0 系列高质感版本，支持反向提示词",
      maxImages: 3,
      negativePrompt: true,
      promptExtendMode: false,
      thinking: false,
    },
    {
      id: "qwen-image-2.0",
      family: "2.0",
      name: "2.0",
      badge: "",
      description: "2.0 系列加速版，支持同步生成与编辑",
      maxImages: 3,
      negativePrompt: true,
      promptExtendMode: false,
      thinking: false,
    },
  ];
  const DEFAULT_PREFERENCES = {
    stage: "select",
    step: 0,
    modelId: "qwen-image-3.5",
    mode: "text-to-image",
    sizePreset: "auto",
    customWidth: 1024,
    customHeight: 1024,
    n: 1,
    promptExtend: true,
    promptExtendMode: "agent",
    enableThinking: false,
    negativePrompt: "",
    forceRgba: false,
    consistentEdit: false,
    seed: "",
    watermark: false,
    prompt: "",
  };
  const IMAGE_TYPES = new Set([
    "image/jpeg",
    "image/png",
    "image/bmp",
    "image/tiff",
    "image/webp",
    "image/gif",
  ]);
  const MASK_IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|bmp)$/i;
  const MASK_MAX_FILE_BYTES = 50 * 1024 * 1024;
  const MASK_MAX_PIXELS = 50_000_000;
  const MASK_HISTORY_LIMIT = 20;
  const MASK_OVERLAY_ALPHA = 0.58;
  const HISTORY_PAGE_SIZE = 12;
  const RESULT_DOWNLOAD_TTL_MS = 24 * 60 * 60 * 1000;
  const CONVERSATION_RESULTS_STORAGE_KEY = "conversationResults";
  let savedDraft = ctx.storage.get("draft", {});
  if (
    savedDraft?.prompt === "一只坐在窗边的橘猫，温暖的夕阳逆光，电影感构图，细节清晰。" &&
    savedDraft?.sizePreset === "16:9-2k" &&
    savedDraft?.n === 2
  ) {
    ctx.storage.remove("draft");
    savedDraft = {};
  }
  const savedResult = ctx.storage.get("lastResult", null);
  const savedConversationResults = ctx.storage.get(CONVERSATION_RESULTS_STORAGE_KEY, []);
  const state = {
    ...DEFAULT_PREFERENCES,
    ...(savedDraft && typeof savedDraft === "object" ? savedDraft : {}),
    stage: "home",
    references: [],
    panelOpen: false,
  };
  let activeJobId = null;
  let launchPending = false;
  let generationStatus = "";
  let generationError = "";
  let lastResult = savedResult;
  let pendingResultRevealJobId = "";
  let historyEntries = [];
  let historyLoading = false;
  let historyLoadingMore = false;
  let historyLoaded = false;
  let historyTotal = 0;
  let historyHasMore = false;
  let historyError = "";
  let historyViewResult = null;
  let historyManaging = false;
  const historySelectedIds = new Set();
  let deleteConfirmationJobIds = [];
  let preservedUrlEntries = [];
  let preservedUrlError = "";
  let resultDetailBackStage = "home";
  let activeConversationKey = "";
  let lastConversationTitle = "";
  let activeGenerationMeta = null;
  let pendingGenerationMeta = null;
  let pinnedResults = Array.isArray(savedConversationResults)
    ? savedConversationResults.filter((item) => item && typeof item === "object" && item.jobId)
    : [];
  const generationNoticesByConversation = new Map();
  const openConversationKeys = new Set();
  const conversationPanelStates = new Map();
  const conversationKeyByTitle = new Map();
  let connection = {
    configured: false,
    endpointMode: "loading",
    endpointValid: true,
    endpointError: "",
    region: "cn-beijing",
    endpointClass: "legacy",
    requestLimitBytes: 16 * 1024 * 1024,
    thresholdBytes: 15 * 1024 * 1024,
  };
  let detachedDraftNotice = Boolean(savedDraft?.hadReferences);
  const panel = owned(document.createElement("section"));
  panel.id = PANEL_ID;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "false");
  panel.setAttribute("aria-label", "Qwen Image 图像生成");
  panel.hidden = true;
  document.body.append(panel);
  const imageViewer = owned(document.createElement("div"));
  imageViewer.id = `codex-plus-ext-${EXT_ID}-viewer`;
  imageViewer.className = "qi-viewer";
  imageViewer.setAttribute("role", "dialog");
  imageViewer.setAttribute("aria-modal", "true");
  imageViewer.setAttribute("aria-label", "图片预览");
  imageViewer.hidden = true;
  document.body.append(imageViewer);
  const maskEditor = owned(document.createElement("section"));
  maskEditor.id = `codex-plus-ext-${EXT_ID}-mask-editor`;
  maskEditor.className = "qi-mask-editor";
  maskEditor.setAttribute("role", "dialog");
  maskEditor.setAttribute("aria-modal", "true");
  maskEditor.setAttribute("aria-label", "蒙版创建");
  maskEditor.hidden = true;
  document.body.append(maskEditor);
  let viewerZoom = 1;
  let viewerPanX = 0;
  let viewerPanY = 0;
  let viewerCaptionBase = "";
  let viewerActiveImage = null;
  let maskFileInput = null;
  let maskEmptyView = null;
  let maskWorkspace = null;
  let maskStage = null;
  let maskEditorCanvas = null;
  let maskCursor = null;
  let maskFileNameLabel = null;
  let maskDimensionsLabel = null;
  let maskStatusLabel = null;
  let maskBrushRange = null;
  let maskEraserRange = null;
  let maskBrushValue = null;
  let maskEraserValue = null;
  let maskBrushModeButton = null;
  let maskEraserModeButton = null;
  let maskUndoButton = null;
  let maskRedoButton = null;
  let maskClearButton = null;
  let maskDownloadButton = null;
  let maskSourceCanvas = null;
  let maskBitmapCanvas = null;
  let maskSourceContext = null;
  let maskBitmapContext = null;
  let maskEditorContext = null;
  let maskImageName = "";
  let maskImageWidth = 0;
  let maskImageHeight = 0;
  let maskTool = "brush";
  let maskBrushSize = 48;
  let maskEraserSize = 72;
  let maskStroke = null;
  let maskHistoryBusy = false;
  let maskDownloadBusy = false;
  let maskLoadToken = 0;
  const maskUndoStack = [];
  const maskRedoStack = [];

  const slotContainers = new Set();
  const slotTurnKeys = new WeakMap();
  const draftPromptsByConversation = new Map();
  const cleanupCallbacks = [];

  function owned(node) {
    node.setAttribute("data-codex-plus-ext", EXT_ID);
    return node;
  }

  function h(tag, options = {}, children = []) {
    const element = document.createElement(tag);
    if (options.className) element.className = options.className;
    if (options.text !== undefined) element.textContent = String(options.text);
    if (options.type) element.type = options.type;
    if (options.title) element.title = options.title;
    if (options.ariaLabel) element.setAttribute("aria-label", options.ariaLabel);
    if (options.disabled) element.disabled = true;
    if (options.attrs) {
      for (const [key, value] of Object.entries(options.attrs)) {
        if (value !== undefined && value !== null && value !== false) element.setAttribute(key, String(value));
      }
    }
    if (options.style) Object.assign(element.style, options.style);
    const list = Array.isArray(children) ? children : [children];
    for (const child of list) {
      if (child === undefined || child === null || child === false) continue;
      element.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return element;
  }

  function icon(name) {
    const paths = {
      spark:
        "M12 2.8c.5 4.3 2.9 6.7 7.2 7.2-4.3.5-6.7 2.9-7.2 7.2-.5-4.3-2.9-6.7-7.2-7.2 4.3-.5 6.7-2.9 7.2-7.2Zm6.4 10.6c.2 2 1.4 3.2 3.4 3.4-2 .2-3.2 1.4-3.4 3.4-.2-2-1.4-3.2-3.4-3.4 2-.2 3.2-1.4 3.4-3.4Z",
      plus: "M12 4.5v15M4.5 12h15",
      close: "m6 6 12 12M18 6 6 18",
      chevron: "m9 6 6 6-6 6",
      back: "m15 18-6-6 6-6",
      edit:
        "M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3ZM14 8l2 2M5 17l2 2",
      image:
        "M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-13Zm0 11 4.5-4.5 3.3 3.3 2.2-2.2 6 6M8.5 9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z",
      mask:
        "M4 5h7v7H4V5Zm9 0h7v7h-7V5ZM4 14h7v5H4v-5Zm9 0h7v5h-7v-5ZM8.5 6.5h1M15 6.5h1v2h-1v-2ZM8.5 16.5h1v1h-1v-1Zm6.5 0h1v1h-1v-1Z",
      brush:
        "m15.5 4 4.5 4.5-9.5 9.5H5v-5.5L15.5 4Zm-8 8 4 4M5 20h14",
      eraser:
        "m4.5 14.5 8-8a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L10 18H7l-2.5-3.5ZM11 18l3-3",
      undo: "M8 7 4 11l4 4M5 11h8a6 6 0 0 1 6 6",
      redo: "m16 7 4 4-4 4m3-4h-8a6 6 0 0 0-6 6",
      trash: "M5 7h14M9 7V4h6v3m-8 0 1 13h8l1-13M10 10v6m4-6v6",
      upload: "M12 16V4m0 0-4 4m4-4 4 4M5 15v5h14v-5",
      folder: "M3.5 6.5h6l1.8 2H20.5v10h-17v-12Zm0 2h17",
      text: "M5 6h14M12 6v13M8 19h8",
      wand:
        "m4 20 3-1 9-9m0 0 3-3-3-3-3 3 3 3ZM5 5v3M3.5 6.5h3M17 15v4M15 17h4",
      download: "M12 3v12m0 0 4-4m-4 4-4-4M4 20h16",
      retry: "M19 8V4l-2.6 2.6A8 8 0 1 0 20 12M19 4h-4",
      warning: "M12 4 3.5 19h17L12 4Zm0 5v5m0 3h.01",
      lock: "M7 10V8a5 5 0 0 1 10 0v2M6 10h12v10H6V10Z",
      check: "m5 12 4 4 10-10",
      home: "m3.5 11 8.5-7 8.5 7M5.5 9.5V20h13V9.5M9.5 20v-6h5v6",
      more: "M5 12h.01M12 12h.01M19 12h.01",
      copy: "M9 8h11v11H9V8ZM5 16H3V3h13v2",
    };
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.8");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", paths[name] || paths.spark);
    svg.append(path);
    return svg;
  }

  function currentModel() {
    return (
      MODELS.find((model) => model.id === state.modelId) ||
      MODELS.find((model) => model.id === DEFAULT_PREFERENCES.modelId) ||
      MODELS[0]
    );
  }

  function normalizeState() {
    if (!MODELS.some((item) => item.id === state.modelId)) state.modelId = DEFAULT_PREFERENCES.modelId;
    const model = currentModel();
    if (!["home", "history", "select", "summary", "result"].includes(state.stage)) state.stage = "home";
    state.step = Math.max(0, Math.min(2, Number(state.step) || 0));
    if (!["text-to-image", "image-edit"].includes(state.mode)) state.mode = "text-to-image";
    if (state.references.length > model.maxImages) state.references = state.references.slice(0, model.maxImages);
    if (!["direct", "agent"].includes(state.promptExtendMode)) {
      state.promptExtendMode = model.defaultPromptExtendMode || "direct";
    }
    if (!model.promptExtendMode) state.promptExtendMode = "direct";
    if (state.mode !== "text-to-image" && !model.agentInEdit) state.promptExtendMode = "direct";
    if (!model.thinking) state.enableThinking = false;
    if (!model.negativePrompt) state.negativePrompt = "";
    if (!model.forceRgba) state.forceRgba = false;
    if (!model.consistentEdit || state.mode !== "image-edit") state.consistentEdit = false;
    if (state.forceRgba) state.consistentEdit = false;
    state.n = Math.max(1, Math.min(6, Number.parseInt(state.n, 10) || 1));
    if (!PAGE_SIZE_PRESETS.some((item) => item.value === state.sizePreset)) state.sizePreset = "auto";
    state.customWidth = Math.max(256, Math.min(4096, Number.parseInt(state.customWidth, 10) || 1024));
    state.customHeight = Math.max(256, Math.min(4096, Number.parseInt(state.customHeight, 10) || 1024));
  }

  function persistDraft() {
    const model = currentModel();
    if (!MODELS.some((item) => item.id === state.modelId)) return;
    ctx.storage.set("draft", {
      modelId: state.modelId,
      mode: state.mode,
      sizePreset: state.sizePreset,
      customWidth: state.customWidth,
      customHeight: state.customHeight,
      n: state.n,
      promptExtend: state.promptExtend,
      promptExtendMode: state.promptExtendMode,
      enableThinking: model.thinking ? state.enableThinking : false,
      negativePrompt: model.negativePrompt ? state.negativePrompt : "",
      forceRgba: model.forceRgba ? state.forceRgba : false,
      consistentEdit: model.consistentEdit ? state.consistentEdit : false,
      seed: state.seed,
      watermark: state.watermark,
      prompt: state.prompt,
      hadReferences: state.references.length > 0,
    });
  }

  function sizeValue() {
    if (state.sizePreset === "custom") return `${state.customWidth}*${state.customHeight}`;
    const preset = PAGE_SIZE_PRESETS.find((item) => item.value === state.sizePreset);
    return preset?.size || "auto";
  }

  function sizeLabel() {
    if (state.sizePreset === "custom") return `${state.customWidth} × ${state.customHeight}`;
    const preset = PAGE_SIZE_PRESETS.find((item) => item.value === state.sizePreset);
    return preset ? preset.label.replace(/^.*·\s*/, "") : "自动";
  }

  function modeLabel() {
    return state.mode === "image-edit" ? "图像编辑 / 图生图" : "文生图";
  }

  function button(label, className, onClick, options = {}) {
    const element = h(
      "button",
      {
        type: "button",
        className,
        title: options.title,
        ariaLabel: options.ariaLabel,
        disabled: options.disabled,
      },
      options.icon ? [icon(options.icon), h("span", { text: label })] : [label],
    );
    element.addEventListener("click", onClick);
    return element;
  }

  function buttonIcon(name, label, className, onClick, options = {}) {
    const element = h(
      "button",
      {
        type: "button",
        className,
        title: options.title || label,
        ariaLabel: label,
        disabled: options.disabled,
      },
      icon(name),
    );
    element.addEventListener("click", onClick);
    return element;
  }

  function resultForStorage(result) {
    if (!result || typeof result !== "object") return null;
    return {
      ...result,
      __hydrating: undefined,
      images: Array.isArray(result.images)
        ? result.images.map((image) => {
            const stored = { ...image };
            delete stored.localDataUrl;
            return stored;
          })
        : [],
    };
  }

  function persistPinnedResults() {
    ctx.storage.set(
      CONVERSATION_RESULTS_STORAGE_KEY,
      pinnedResults.map(resultForStorage).filter(Boolean),
    );
  }

  function addPinnedResult(result) {
    if (!result?.jobId || !result.conversationKey || !result.turnKey) return;
    pinnedResults = [
      result,
      ...pinnedResults.filter((item) => item?.jobId !== result.jobId),
    ];
    persistPinnedResults();
  }

  function findKnownResult(jobId) {
    if (!jobId) return null;
    return (
      pinnedResults.find((item) => item?.jobId === jobId) ||
      historyEntries.find((item) => item?.jobId === jobId) ||
      (lastResult?.jobId === jobId ? lastResult : null)
    );
  }

  function latestTurnKeyFromDom() {
    const turns = [...document.querySelectorAll("[data-turn-key]")].filter(
      (element) => !element.closest(`#${PANEL_ID}`) && element.isConnected,
    );
    return turns.length ? String(turns[turns.length - 1].getAttribute("data-turn-key") || "") : "";
  }

  function generationMetaForConversation(conversationKey = activeConversationKey) {
    if (!conversationKey) return null;
    if (activeGenerationMeta?.conversationKey === conversationKey) return activeGenerationMeta;
    if (pendingGenerationMeta?.conversationKey === conversationKey) return pendingGenerationMeta;
    return null;
  }

  function returnToHome(options = {}) {
    const meta = generationMetaForConversation();
    if (meta) meta.returnedHome = true;
    state.stage = "home";
    state.step = 0;
    historyViewResult = null;
    historyManaging = false;
    historySelectedIds.clear();
    deleteConfirmationJobIds = [];
    resultDetailBackStage = "home";
    renderPanel();
    if (!options.skipHistory) void refreshHistory();
  }

  function addStyle() {
    const style = h("style");
    style.id = STYLE_ID;
    style.setAttribute("data-codex-plus-ext", EXT_ID);
    style.textContent = `
      #${PANEL_ID} {
        --qi-accent: #4f8cff;
        --qi-accent-2: #7c5cff;
        --qi-success: #29b77a;
        --qi-danger: #e35d6a;
        --qi-surface: color-mix(in srgb, var(--codex-plus-bg-elevated, #202124) 94%, transparent);
        --qi-surface-solid: var(--codex-plus-bg-elevated, #202124);
        --qi-text: var(--codex-plus-text, #f2f3f5);
        --qi-muted: color-mix(in srgb, var(--qi-text) 62%, transparent);
        --qi-border: var(--codex-plus-border, rgba(255,255,255,.13));
        --qi-subtle: color-mix(in srgb, var(--qi-text) 7%, transparent);
        position: fixed;
        z-index: 1600;
        width: min(780px, calc(100vw - 48px));
        max-height: min(72vh, 760px);
        display: flex;
        flex-direction: column;
        color: var(--qi-text);
        background: var(--qi-surface);
        border: 1px solid color-mix(in srgb, var(--qi-border) 88%, var(--qi-accent));
        border-radius: 18px;
        box-shadow: 0 20px 70px rgba(0,0,0,.36), 0 2px 8px rgba(0,0,0,.18);
        backdrop-filter: blur(22px) saturate(1.25);
        overflow: hidden;
        font: 13px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
      }
      #${PANEL_ID}[hidden] { display: none !important; }
      #${PANEL_ID} *, #${PANEL_ID} *::before, #${PANEL_ID} *::after { box-sizing: border-box; }
      #${PANEL_ID} button, #${PANEL_ID} input, #${PANEL_ID} textarea, #${PANEL_ID} select { font: inherit; color: inherit; }
      #${PANEL_ID} button { cursor: pointer; }
      #${PANEL_ID} button:disabled { cursor: not-allowed; opacity: .48; }
      #${PANEL_ID} svg { width: 18px; height: 18px; flex: 0 0 auto; }
      .qi-header { display:flex; align-items:center; gap:12px; padding:14px 16px 12px; border-bottom:1px solid var(--qi-border); }
      .qi-header-home { height:30px; padding:0 9px; gap:5px; font-size:11px; color:var(--qi-muted); }
      .qi-header-home svg { width:14px; height:14px; }
      .qi-brand { width:34px; height:34px; display:grid; place-items:center; color:#fff; border-radius:11px; background:linear-gradient(135deg,var(--qi-accent),var(--qi-accent-2)); box-shadow:0 7px 20px color-mix(in srgb,var(--qi-accent) 35%,transparent); }
      .qi-title { font-size:14px; font-weight:650; letter-spacing:.01em; }
      .qi-subtitle { margin-top:2px; color:var(--qi-muted); font-size:11.5px; }
      .qi-spacer { flex:1; }
      .qi-icon-btn { width:30px; height:30px; display:grid; place-items:center; border:1px solid transparent; border-radius:9px; background:transparent; color:var(--qi-muted); }
      .qi-icon-btn:hover { background:var(--qi-subtle); color:var(--qi-text); }
      .qi-body { min-height:0; overflow:auto; padding:16px; scrollbar-width:thin; }
      .qi-body::-webkit-scrollbar { width:8px; }
      .qi-body::-webkit-scrollbar-thumb { background:color-mix(in srgb,var(--qi-text) 20%,transparent); border-radius:999px; }
      .qi-steps { display:flex; align-items:center; gap:8px; margin-bottom:16px; }
      .qi-step { display:flex; align-items:center; gap:7px; padding:0; border:0; background:transparent; color:var(--qi-muted); }
      .qi-step-number { width:22px; height:22px; display:grid; place-items:center; border:1px solid var(--qi-border); border-radius:50%; font-size:11px; font-weight:650; }
      .qi-step.is-active { color:var(--qi-text); }
      .qi-step.is-active .qi-step-number { color:#fff; border-color:transparent; background:var(--qi-accent); }
      .qi-step.is-done .qi-step-number { color:var(--qi-success); border-color:color-mix(in srgb,var(--qi-success) 55%,transparent); }
      .qi-step-line { height:1px; flex:1; background:var(--qi-border); }
      .qi-section-title { margin:0 0 4px; font-size:15px; font-weight:680; }
      .qi-section-desc { margin:0 0 14px; color:var(--qi-muted); font-size:12px; }
      .qi-model-groups { display:grid; gap:14px; }
      .qi-model-group-title { display:flex; align-items:center; gap:8px; margin-bottom:7px; color:var(--qi-muted); font-size:11.5px; font-weight:650; text-transform:uppercase; letter-spacing:.06em; }
      .qi-model-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:9px; }
      .qi-card-choice { position:relative; width:100%; min-height:82px; padding:12px 12px 10px; text-align:left; border:1px solid var(--qi-border); border-radius:13px; background:color-mix(in srgb,var(--qi-text) 3%,transparent); transition:border-color .15s,background .15s,transform .15s; }
      .qi-card-choice:hover { border-color:color-mix(in srgb,var(--qi-accent) 55%,var(--qi-border)); background:color-mix(in srgb,var(--qi-accent) 7%,transparent); }
      .qi-card-choice.is-selected { border-color:var(--qi-accent); background:color-mix(in srgb,var(--qi-accent) 12%,transparent); box-shadow:0 0 0 1px color-mix(in srgb,var(--qi-accent) 35%,transparent) inset; }
      .qi-choice-head { display:flex; align-items:center; gap:7px; font-weight:650; }
      .qi-badge { padding:2px 6px; border-radius:999px; background:color-mix(in srgb,var(--qi-accent) 16%,transparent); color:color-mix(in srgb,var(--qi-accent) 80%,var(--qi-text)); font-size:10px; font-weight:650; }
      .qi-choice-desc { margin-top:5px; color:var(--qi-muted); font-size:11.5px; }
      .qi-choice-meta { margin-top:7px; color:var(--qi-muted); font-size:10.5px; }
      .qi-home-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(210px,1fr)); gap:12px; margin-top:16px; }
      .qi-home-choice { min-height:148px; display:grid; grid-template-columns:42px minmax(0,1fr) 24px; align-items:center; gap:12px; padding:16px; text-align:left; border:1px solid var(--qi-border); border-radius:15px; background:color-mix(in srgb,var(--qi-text) 3%,transparent); transition:border-color .16s ease,background .16s ease,transform .16s ease; }
      .qi-home-choice:hover { transform:translateY(-1px); border-color:color-mix(in srgb,var(--qi-accent) 58%,var(--qi-border)); background:color-mix(in srgb,var(--qi-accent) 8%,transparent); }
      .qi-home-choice.is-primary { border-color:color-mix(in srgb,var(--qi-accent) 38%,var(--qi-border)); background:linear-gradient(145deg,color-mix(in srgb,var(--qi-accent) 13%,transparent),color-mix(in srgb,var(--qi-accent-2) 8%,transparent)); }
      .qi-home-choice-icon { width:42px; height:42px; display:grid; place-items:center; color:#fff; border-radius:12px; background:linear-gradient(135deg,var(--qi-accent),var(--qi-accent-2)); }
      .qi-home-choice-icon.is-history { background:color-mix(in srgb,var(--qi-text) 12%,transparent); color:var(--qi-text); }
      .qi-home-choice-icon.is-mask { background:linear-gradient(135deg,#22bfa4,#2689d9); }
      .qi-home-choice-icon svg { width:22px; height:22px; }
      .qi-home-choice-copy { min-width:0; display:grid; gap:5px; }
      .qi-home-choice-copy strong { font-size:15px; }
      .qi-home-choice-copy span { color:var(--qi-muted); font-size:11.5px; line-height:1.5; }
      .qi-home-choice-arrow { color:var(--qi-muted); }
      .qi-home-note { display:flex; align-items:flex-start; gap:8px; margin-top:13px; padding:9px 10px; border-radius:10px; color:var(--qi-muted); background:var(--qi-subtle); font-size:11px; }
      .qi-home-note svg { width:16px; height:16px; margin-top:1px; color:var(--qi-accent); }
      .qi-history-heading { display:flex; align-items:flex-start; gap:12px; justify-content:space-between; }
      .qi-history-heading .qi-section-desc { margin-bottom:12px; }
      .qi-history-list { display:grid; gap:10px; }
      .qi-history-card { display:grid; grid-template-columns:190px minmax(0,1fr); gap:13px; padding:11px; border:1px solid var(--qi-border); border-radius:14px; background:color-mix(in srgb,var(--qi-text) 2.5%,transparent); }
      .qi-history-card.is-managing { cursor:pointer; }
      .qi-history-card.is-selected { border-color:color-mix(in srgb,var(--qi-accent) 60%,var(--qi-border)); background:color-mix(in srgb,var(--qi-accent) 7%,transparent); box-shadow:0 0 0 1px color-mix(in srgb,var(--qi-accent) 20%,transparent); }
      .qi-history-preview { position:relative; width:190px; height:142px; display:grid; place-items:center; overflow:hidden; padding:0; border:1px solid var(--qi-border); border-radius:11px; background:var(--qi-subtle); cursor:zoom-in; }
      .qi-history-preview:hover { border-color:var(--qi-accent); }
      .qi-history-preview img { width:100%; height:100%; object-fit:contain; display:block; }
      .qi-history-preview-placeholder { color:var(--qi-muted); }
      .qi-history-preview-placeholder svg { width:28px; height:28px; }
      .qi-history-count { position:absolute; right:6px; bottom:6px; padding:2px 6px; border-radius:999px; color:#fff; background:rgba(0,0,0,.62); font-size:10px; }
      .qi-history-info { min-width:0; display:grid; align-content:start; gap:5px; }
      .qi-history-model-row { display:flex; align-items:center; gap:7px; }
      .qi-history-model-row strong { font-size:13px; }
      .qi-history-prompt { display:-webkit-box; overflow:hidden; color:var(--qi-muted); font-size:11px; line-height:1.45; -webkit-line-clamp:2; -webkit-box-orient:vertical; }
      .qi-history-meta { color:var(--qi-muted); font-size:10.5px; }
      .qi-history-expiry { color:var(--qi-success); font-size:10.5px; font-weight:600; }
      .qi-history-expiry.is-expired { color:var(--qi-danger); }
      .qi-history-actions { display:flex; align-items:center; gap:7px; margin-top:2px; }
      .qi-history-actions .qi-button { height:30px; padding:0 10px; font-size:11px; }
      .qi-history-select { display:inline-flex; align-items:center; gap:6px; width:max-content; margin-bottom:2px; color:var(--qi-muted); font-size:10.5px; font-weight:600; cursor:pointer; user-select:none; }
      .qi-history-select input { width:15px; height:15px; margin:0; accent-color:var(--qi-accent); cursor:pointer; }
      .qi-history-heading-actions { display:flex; align-items:center; justify-content:flex-end; flex-wrap:wrap; gap:7px; }
      .qi-history-heading-actions .qi-button { height:31px; padding:0 10px; font-size:11px; }
      .qi-button.is-danger { color:var(--qi-danger); border-color:color-mix(in srgb,var(--qi-danger) 34%,var(--qi-border)); }
      .qi-button.is-danger:hover:not(:disabled) { background:color-mix(in srgb,var(--qi-danger) 9%,transparent); }
      .qi-history-pagination { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:12px; padding:10px 12px; border:1px solid var(--qi-border); border-radius:12px; color:var(--qi-muted); background:var(--qi-subtle); font-size:11px; }
      .qi-history-pagination .qi-button { height:31px; padding:0 10px; font-size:11px; }
      .qi-history-pagination-done { color:var(--qi-success); font-weight:600; }
      .qi-history-state { min-height:180px; display:flex; align-items:center; justify-content:center; gap:9px; color:var(--qi-muted); }
      .qi-history-empty { min-height:220px; display:grid; place-items:center; align-content:center; gap:7px; color:var(--qi-muted); text-align:center; }
      .qi-preserved-urls { display:grid; gap:8px; margin-top:18px; padding-top:16px; border-top:1px solid var(--qi-border); }
      .qi-preserved-urls h3 { margin:0; font-size:12.5px; }
      .qi-preserved-urls > p { margin:0; color:var(--qi-muted); font-size:11px; line-height:1.55; }
      .qi-preserved-url-list { display:grid; gap:7px; }
      .qi-preserved-url-row { display:grid; gap:5px; padding:9px 10px; border:1px solid var(--qi-border); border-radius:11px; background:color-mix(in srgb,var(--qi-text) 2.5%,transparent); }
      .qi-preserved-url-head { display:flex; align-items:center; justify-content:space-between; gap:8px; color:var(--qi-muted); font-size:10.5px; }
      .qi-delete-confirm-backdrop { position:fixed; inset:0; z-index:2400; display:grid; place-items:center; padding:24px; background:rgba(4,7,13,.58); backdrop-filter:blur(5px); -webkit-app-region:no-drag; }
      .qi-delete-confirm { width:min(520px,calc(100vw - 40px)); padding:20px; border:1px solid var(--qi-border); border-radius:16px; color:var(--qi-text); background:var(--qi-surface-solid); box-shadow:0 20px 70px rgba(0,0,0,.42); }
      .qi-delete-confirm h3 { margin:0 0 10px; font-size:16px; }
      .qi-delete-confirm p { margin:0; color:var(--qi-muted); font-size:12.5px; line-height:1.65; }
      .qi-delete-confirm-actions { display:flex; justify-content:flex-end; gap:8px; margin-top:18px; }
      .qi-history-empty svg { width:34px; height:34px; }
      .qi-history-empty strong { color:var(--qi-text); font-size:14px; }
      .qi-history-empty span { font-size:11.5px; }
      .qi-form-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; }
      .qi-field { display:grid; gap:6px; }
      .qi-field.is-wide { grid-column:1/-1; }
      .qi-label { color:var(--qi-muted); font-size:11.5px; font-weight:600; }
      .qi-help { color:var(--qi-muted); font-size:10.5px; }
      .qi-input, .qi-select, .qi-textarea { width:100%; border:1px solid var(--qi-border); border-radius:10px; outline:none; background:color-mix(in srgb,var(--qi-text) 4%,transparent); transition:border-color .15s,box-shadow .15s; }
      .qi-input, .qi-select { height:36px; padding:0 10px; }
      .qi-textarea { min-height:88px; resize:vertical; padding:9px 10px; line-height:1.55; }
      .qi-input:focus, .qi-select:focus, .qi-textarea:focus { border-color:var(--qi-accent); box-shadow:0 0 0 3px color-mix(in srgb,var(--qi-accent) 16%,transparent); }
      .qi-segment { display:flex; padding:3px; border:1px solid var(--qi-border); border-radius:11px; background:color-mix(in srgb,var(--qi-text) 3%,transparent); }
      .qi-segment button { flex:1; padding:7px 8px; border:0; border-radius:8px; background:transparent; color:var(--qi-muted); }
      .qi-segment button.is-selected { color:var(--qi-text); background:var(--qi-surface-solid); box-shadow:0 1px 5px rgba(0,0,0,.16); }
      .qi-toggle-row { min-height:48px; display:flex; align-items:center; gap:12px; padding:9px 10px; border:1px solid var(--qi-border); border-radius:11px; }
      .qi-toggle-copy { flex:1; }
      .qi-toggle-title { font-size:12.5px; font-weight:600; }
      .qi-toggle-desc { margin-top:2px; color:var(--qi-muted); font-size:10.5px; }
      .qi-switch { position:relative; width:36px; height:21px; padding:0; border:0; border-radius:999px; background:color-mix(in srgb,var(--qi-text) 20%,transparent); }
      .qi-switch::after { content:""; position:absolute; top:3px; left:3px; width:15px; height:15px; border-radius:50%; background:#fff; box-shadow:0 1px 3px rgba(0,0,0,.25); transition:transform .15s; }
      .qi-switch.is-on { background:var(--qi-accent); }
      .qi-switch.is-on::after { transform:translateX(15px); }
      .qi-footer { display:flex; align-items:center; gap:8px; padding:11px 16px; border-top:1px solid var(--qi-border); background:color-mix(in srgb,var(--qi-surface-solid) 80%,transparent); }
      .qi-button { height:34px; display:inline-flex; align-items:center; justify-content:center; gap:7px; padding:0 12px; border:1px solid var(--qi-border); border-radius:10px; background:transparent; }
      .qi-button:hover:not(:disabled) { background:var(--qi-subtle); }
      .qi-button.is-primary { color:#fff; border-color:transparent; background:linear-gradient(135deg,var(--qi-accent),color-mix(in srgb,var(--qi-accent-2) 72%,var(--qi-accent))); box-shadow:0 6px 18px color-mix(in srgb,var(--qi-accent) 27%,transparent); }
      .qi-button.is-primary:hover:not(:disabled) { filter:brightness(1.08); background:linear-gradient(135deg,var(--qi-accent),color-mix(in srgb,var(--qi-accent-2) 72%,var(--qi-accent))); }
      .qi-button.is-danger { color:var(--qi-danger); }
      .qi-summary { display:grid; gap:7px; }
      .qi-summary-row { display:grid; grid-template-columns:96px minmax(0,1fr) auto; align-items:center; gap:10px; min-height:46px; padding:8px 10px; border:1px solid var(--qi-border); border-radius:11px; background:color-mix(in srgb,var(--qi-text) 2.5%,transparent); }
      .qi-summary-label { color:var(--qi-muted); font-size:11.5px; }
      .qi-summary-value { min-width:0; font-size:12.5px; overflow-wrap:anywhere; }
      .qi-summary-value small { display:block; margin-top:2px; color:var(--qi-muted); font-size:10.5px; }
      .qi-edit-btn { display:inline-flex; align-items:center; gap:4px; padding:5px 7px; border:0; border-radius:8px; background:transparent; color:var(--qi-muted); font-size:11px; }
      .qi-edit-btn:hover { color:var(--qi-text); background:var(--qi-subtle); }
      .qi-ref-row { grid-template-columns:96px minmax(0,1fr); }
      .qi-ref-zone { display:flex; align-items:center; gap:8px; min-width:0; overflow-x:auto; padding:3px 1px 5px; scrollbar-width:thin; }
      .qi-ref-tile, .qi-add-tile { position:relative; width:78px; height:78px; flex:0 0 auto; border-radius:11px; }
      .qi-ref-tile { overflow:hidden; border:1px solid var(--qi-border); background:var(--qi-subtle); }
      .qi-ref-tile img { width:100%; height:100%; object-fit:cover; display:block; }
      .qi-ref-fallback { width:100%; height:100%; display:grid; place-items:center; color:var(--qi-muted); }
      .qi-ref-fallback svg { width:30px; height:30px; }
      .qi-ref-index { position:absolute; left:5px; top:5px; min-width:22px; padding:2px 5px; border-radius:6px; color:#fff; background:rgba(0,0,0,.66); font-size:10px; text-align:center; backdrop-filter:blur(6px); }
      .qi-ref-actions { position:absolute; right:4px; top:4px; display:flex; gap:3px; }
      .qi-ref-actions button { width:20px; height:20px; display:grid; place-items:center; padding:0; border:0; border-radius:6px; color:#fff; background:rgba(0,0,0,.62); backdrop-filter:blur(6px); }
      .qi-ref-actions svg { width:12px !important; height:12px !important; }
      .qi-add-tile { display:grid; place-items:center; gap:3px; align-content:center; border:1px dashed color-mix(in srgb,var(--qi-text) 28%,transparent); background:color-mix(in srgb,var(--qi-accent) 5%,transparent); color:var(--qi-muted); }
      .qi-add-tile:hover { border-color:var(--qi-accent); color:var(--qi-text); background:color-mix(in srgb,var(--qi-accent) 10%,transparent); }
      .qi-add-tile span { font-size:10px; }
      .qi-ref-empty-note { color:var(--qi-muted); font-size:11px; }
      .qi-info-banner { display:flex; gap:8px; align-items:flex-start; margin-bottom:10px; padding:9px 10px; border:1px solid color-mix(in srgb,var(--qi-accent) 28%,var(--qi-border)); border-radius:10px; background:color-mix(in srgb,var(--qi-accent) 7%,transparent); color:var(--qi-muted); font-size:11px; }
      .qi-info-banner svg { margin-top:1px; color:var(--qi-accent); }
      .qi-generation-banner { align-items:center; justify-content:space-between; gap:12px; }
      .qi-generation-banner-copy { min-width:0; display:flex; align-items:center; gap:8px; }
      .qi-generation-banner-copy span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .qi-generation-banner .qi-button { height:29px; flex:0 0 auto; padding:0 9px; font-size:10.5px; }
      .qi-prompt-box { margin-top:12px; padding:11px; border:1px solid var(--qi-border); border-radius:12px; background:color-mix(in srgb,var(--qi-text) 2.5%,transparent); }
      .qi-prompt-head { display:flex; align-items:center; gap:8px; margin-bottom:7px; }
      .qi-prompt-head strong { font-size:12.5px; }
      .qi-prompt-head span { color:var(--qi-muted); font-size:10.5px; }
      .qi-status { min-width:0; color:var(--qi-muted); font-size:11px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .qi-status.is-error { color:var(--qi-danger); }
      .qi-progress-ring { width:16px; height:16px; border:2px solid color-mix(in srgb,var(--qi-text) 20%,transparent); border-top-color:var(--qi-accent); border-radius:50%; animation:qi-spin .8s linear infinite; }
      @keyframes qi-spin { to { transform:rotate(360deg); } }
      .qi-results { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; }
      .qi-result { overflow:hidden; border:1px solid var(--qi-border); border-radius:13px; background:color-mix(in srgb,var(--qi-text) 3%,transparent); }
      .qi-result-image-button { display:block; width:100%; padding:0; border:0; background:transparent; cursor:zoom-in; }
      .qi-result-image-button:focus-visible { outline:2px solid var(--qi-accent); outline-offset:-2px; }
      .qi-result img { display:block; width:100%; max-height:350px; object-fit:contain; background:color-mix(in srgb,var(--qi-text) 4%,transparent); transition:opacity .15s ease; }
      .qi-result-image-button:hover img { opacity:.88; }
      .qi-result-meta { display:flex; align-items:center; gap:8px; padding:8px; }
      .qi-result-meta span { flex:1; min-width:0; color:var(--qi-muted); font-size:10.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .qi-result-meta button { border:0; background:transparent; color:var(--qi-muted); }
      .qi-result > .qi-download-url { margin:0 8px 8px; }
      .qi-result-summary { margin-top:12px; padding:10px; border-radius:11px; background:var(--qi-subtle); color:var(--qi-muted); font-size:11px; }
      .qi-result-summary strong { display:block; margin-bottom:3px; color:var(--qi-text); }
      .qi-result-prompts { display:grid; gap:10px; margin-top:12px; }
      .qi-result-prompt { padding:11px 12px; border:1px solid var(--qi-border); border-radius:12px; background:color-mix(in srgb,var(--qi-text) 2.5%,transparent); }
      .qi-result-prompt-head { display:flex; align-items:center; gap:8px; margin-bottom:8px; }
      .qi-result-prompt-head strong { flex:1; font-size:12px; }
      .qi-result-prompt-copy { height:27px; padding:0 8px; font-size:10.5px; }
      .qi-result-prompt-copy svg { width:13px; height:13px; }
      .qi-result-prompt-text { color:var(--qi-text); font-size:11.5px; line-height:1.65; white-space:pre-wrap; overflow-wrap:anywhere; user-select:text; }
      .qi-thread-card {
        --qi-accent:#4f8cff;
        --qi-accent-2:#7c5cff;
        --qi-text:var(--codex-plus-text,#f2f3f5);
        --qi-muted:color-mix(in srgb,var(--qi-text) 62%,transparent);
        --qi-border:var(--codex-plus-border,rgba(255,255,255,.13));
        --qi-subtle:color-mix(in srgb,var(--qi-text) 7%,transparent);
        margin:10px 0 4px;
        padding:14px;
        border:1px solid var(--qi-border);
        border-radius:16px;
        color:var(--qi-text);
        background:color-mix(in srgb,var(--codex-plus-bg-elevated,#202124) 90%,transparent);
        box-shadow:0 5px 22px rgba(0,0,0,.14);
      }
      .qi-thread-head { display:flex; align-items:center; gap:10px; margin-bottom:11px; }
      .qi-thread-logo { width:27px; height:27px; display:grid; place-items:center; color:#fff; border-radius:8px; background:linear-gradient(135deg,var(--qi-accent,#4f8cff),var(--qi-accent-2,#7c5cff)); }
      .qi-thread-logo svg { width:16px; height:16px; }
      .qi-thread-title { flex:1; min-width:0; font-size:13px; font-weight:650; }
      .qi-thread-title small { display:block; margin-top:2px; color:var(--qi-muted); font-size:11px; font-weight:450; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .qi-thread-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(250px,1fr)); gap:12px; }
      .qi-thread-image-button { position:relative; display:block; width:100%; padding:0; overflow:hidden; border:1px solid var(--qi-border); border-radius:12px; background:var(--qi-subtle); cursor:zoom-in; }
      .qi-thread-image-button:focus-visible { outline:2px solid var(--qi-accent); outline-offset:2px; }
      .qi-thread-grid img { display:block; width:100%; height:auto; max-height:520px; object-fit:contain; transition:transform .18s ease,opacity .18s ease; }
      .qi-thread-image-button:hover img { transform:scale(1.015); opacity:.94; }
      .qi-thread-image-hint { position:absolute; right:9px; bottom:9px; padding:4px 8px; border-radius:999px; color:#fff; background:rgba(0,0,0,.58); font-size:10px; backdrop-filter:blur(8px); opacity:0; transition:opacity .15s ease; }
      .qi-thread-image-button:hover .qi-thread-image-hint,
      .qi-thread-image-button:focus-visible .qi-thread-image-hint { opacity:1; }
      .qi-thread-actions { display:flex; align-items:center; gap:9px; margin-top:12px; }
      .qi-thread-card .qi-button { height:34px; display:inline-flex; flex-direction:row; align-items:center; justify-content:center; gap:7px; padding:0 12px; border:1px solid var(--qi-border); border-radius:10px; color:var(--qi-text); background:transparent; font:600 12px/1 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif; white-space:nowrap; cursor:pointer; }
      .qi-thread-card .qi-button:hover { background:var(--qi-subtle); }
      .qi-thread-card .qi-button.is-primary { color:#fff; border-color:transparent; background:linear-gradient(135deg,var(--qi-accent),color-mix(in srgb,var(--qi-accent-2) 72%,var(--qi-accent))); box-shadow:0 6px 18px color-mix(in srgb,var(--qi-accent) 25%,transparent); }
      .qi-thread-card .qi-button svg { width:16px; height:16px; flex:0 0 auto; }
      .qi-download-url { display:flex; align-items:center; gap:8px; min-width:0; margin-top:8px; padding:7px 8px; border:1px solid var(--qi-border); border-radius:9px; background:var(--qi-subtle); }
      .qi-download-url.is-compact { margin-top:11px; }
      .qi-download-url-label { flex:0 0 auto; color:var(--qi-muted); font-size:10px; font-weight:600; }
      .qi-download-url-link { flex:1; min-width:0; overflow:hidden; color:var(--qi-accent); font:10.5px/1.4 ui-monospace,SFMono-Regular,Consolas,monospace; text-decoration:none; text-overflow:ellipsis; white-space:nowrap; }
      .qi-download-url-link:hover { text-decoration:underline; }
      .qi-download-url-expired { flex:1; min-width:0; color:var(--qi-muted); font-size:10.5px; }
      .qi-url-copy { height:26px; display:inline-flex; flex:0 0 auto; align-items:center; gap:4px; padding:0 7px; border:1px solid var(--qi-border); border-radius:7px; color:var(--qi-muted); background:transparent; font-size:10px; cursor:pointer; }
      .qi-url-copy:hover { color:var(--qi-text); background:color-mix(in srgb,var(--qi-text) 8%,transparent); }
      .qi-url-copy svg { width:12px; height:12px; }
      .qi-viewer { position:fixed; inset:0; z-index:2200; display:flex; align-items:center; justify-content:center; padding:36px; color:#fff; background:rgba(5,7,12,.88); backdrop-filter:blur(14px); -webkit-app-region:no-drag; }
      .qi-viewer[hidden] { display:none !important; }
      .qi-viewer-frame { position:relative; display:flex; align-items:center; justify-content:center; max-width:96vw; max-height:92vh; }
      .qi-viewer-image { display:block; max-width:min(96vw,1600px); max-height:90vh; width:auto; height:auto; object-fit:contain; border-radius:12px; box-shadow:0 18px 70px rgba(0,0,0,.5); cursor:grab; user-select:none; -webkit-user-drag:none; touch-action:none; transform-origin:center center; will-change:transform; }
      .qi-viewer-image.is-dragging { cursor:grabbing; }
      .qi-viewer-close { position:fixed; top:72px; right:28px; width:40px; height:40px; display:grid; place-items:center; padding:0; border:1px solid rgba(255,255,255,.24); border-radius:50%; color:#fff; background:rgba(20,22,28,.78); cursor:pointer; -webkit-app-region:no-drag; }
      .qi-viewer-close:hover { background:rgba(48,51,62,.92); }
      .qi-viewer-close svg { width:19px; height:19px; }
      .qi-viewer-caption { position:fixed; left:50%; bottom:14px; transform:translateX(-50%); padding:5px 10px; border-radius:999px; color:rgba(255,255,255,.72); background:rgba(10,12,18,.58); font:11px/1.2 ui-sans-serif,system-ui,sans-serif; }
      .qi-mask-editor {
        --qi-accent:#4f8cff;
        --qi-accent-2:#7c5cff;
        --qi-success:#29b77a;
        --qi-danger:#e35d6a;
        --qi-surface:color-mix(in srgb,var(--codex-plus-bg-elevated,#202124) 96%,transparent);
        --qi-surface-solid:var(--codex-plus-bg-elevated,#202124);
        --qi-text:var(--codex-plus-text,#f2f3f5);
        --qi-muted:color-mix(in srgb,var(--qi-text) 62%,transparent);
        --qi-border:var(--codex-plus-border,rgba(255,255,255,.13));
        --qi-subtle:color-mix(in srgb,var(--qi-text) 7%,transparent);
        position:fixed;
        inset:0;
        z-index:2150;
        display:flex;
        flex-direction:column;
        gap:13px;
        padding:72px 24px 24px;
        color:var(--qi-text);
        background:rgba(5,7,12,.94);
        backdrop-filter:blur(18px) saturate(1.15);
        -webkit-app-region:no-drag;
        font:13px/1.45 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;
      }
      .qi-mask-editor[hidden] { display:none !important; }
      .qi-mask-editor *, .qi-mask-editor *::before, .qi-mask-editor *::after { box-sizing:border-box; }
      .qi-mask-editor button, .qi-mask-editor input { font:inherit; color:inherit; }
      .qi-mask-editor button { cursor:pointer; }
      .qi-mask-editor button:disabled { cursor:not-allowed; opacity:.45; }
      .qi-mask-editor svg { width:18px; height:18px; flex:0 0 auto; }
      .qi-mask-editor.is-dragging .qi-mask-main { outline:2px solid var(--qi-accent); outline-offset:-2px; }
      .qi-mask-header { width:100%; max-width:1580px; margin:0 auto; display:flex; align-items:center; gap:12px; padding:11px 13px; border:1px solid var(--qi-border); border-radius:16px; background:var(--qi-surface); box-shadow:0 12px 38px rgba(0,0,0,.28); }
      .qi-mask-brand { width:36px; height:36px; display:grid; place-items:center; color:#fff; border-radius:11px; background:linear-gradient(135deg,var(--qi-accent),var(--qi-accent-2)); box-shadow:0 7px 20px color-mix(in srgb,var(--qi-accent) 34%,transparent); }
      .qi-mask-title { font-size:14px; font-weight:680; }
      .qi-mask-subtitle { margin-top:2px; color:var(--qi-muted); font-size:11px; }
      .qi-mask-main { width:100%; max-width:1580px; min-height:0; flex:1; margin:0 auto; border-radius:18px; }
      .qi-mask-empty { height:100%; min-height:360px; display:grid; place-items:center; align-content:center; gap:10px; padding:40px; text-align:center; border:1px dashed color-mix(in srgb,var(--qi-text) 24%,transparent); border-radius:18px; background:var(--qi-surface); }
      .qi-mask-empty-icon { width:58px; height:58px; display:grid; place-items:center; color:#fff; border-radius:17px; background:linear-gradient(135deg,var(--qi-accent),var(--qi-accent-2)); }
      .qi-mask-empty-icon svg { width:30px; height:30px; }
      .qi-mask-empty h2 { margin:3px 0 0; font-size:18px; }
      .qi-mask-empty p { max-width:500px; margin:0; color:var(--qi-muted); font-size:12px; line-height:1.65; }
      .qi-mask-empty .qi-button { height:38px; margin-top:4px; padding:0 15px; }
      .qi-mask-empty-note { color:var(--qi-muted); font-size:10.5px; }
      .qi-mask-workspace { height:100%; min-height:0; display:grid; grid-template-columns:minmax(0,1fr) 278px; gap:13px; }
      .qi-mask-workspace[hidden] { display:none !important; }
      .qi-mask-stage { position:relative; min-width:0; min-height:0; display:grid; place-items:center; overflow:hidden; border:1px solid var(--qi-border); border-radius:18px; background:linear-gradient(45deg,#080b12 25%,#0c101a 25% 50%,#080b12 50% 75%,#0c101a 75%); background-size:24px 24px; box-shadow:inset 0 0 0 1px rgba(255,255,255,.025); }
      .qi-mask-editor-canvas { display:block; max-width:none; max-height:none; border-radius:3px; background:#000; box-shadow:0 12px 46px rgba(0,0,0,.48); cursor:none; touch-action:none; user-select:none; -webkit-user-drag:none; }
      .qi-mask-cursor { position:absolute; left:0; top:0; width:24px; height:24px; transform:translate(-50%,-50%); border:1.5px solid #fff; border-radius:50%; box-shadow:0 0 0 1px rgba(0,0,0,.9),inset 0 0 0 1px rgba(0,0,0,.48); pointer-events:none; z-index:4; }
      .qi-mask-cursor.is-eraser { border-color:#74a2ff; border-style:dashed; }
      .qi-mask-cursor[hidden] { display:none !important; }
      .qi-mask-stage-badge { position:absolute; left:11px; top:11px; z-index:3; padding:5px 8px; border:1px solid rgba(255,255,255,.13); border-radius:8px; color:rgba(255,255,255,.72); background:rgba(8,10,16,.68); font-size:10.5px; backdrop-filter:blur(10px); pointer-events:none; }
      .qi-mask-side { min-height:0; overflow:auto; display:flex; flex-direction:column; gap:14px; padding:14px; border:1px solid var(--qi-border); border-radius:18px; background:var(--qi-surface); box-shadow:0 12px 38px rgba(0,0,0,.23); scrollbar-width:thin; }
      .qi-mask-side-section { display:grid; gap:8px; }
      .qi-mask-side-title { color:var(--qi-muted); font-size:10.5px; font-weight:700; letter-spacing:.05em; text-transform:uppercase; }
      .qi-mask-file { display:grid; gap:4px; padding:10px; border:1px solid var(--qi-border); border-radius:11px; background:var(--qi-subtle); }
      .qi-mask-file strong { overflow:hidden; font-size:11.5px; text-overflow:ellipsis; white-space:nowrap; }
      .qi-mask-file span { color:var(--qi-muted); font-size:10.5px; overflow-wrap:anywhere; }
      .qi-mask-side .qi-segment { padding:3px; }
      .qi-mask-side .qi-segment button { display:flex; align-items:center; justify-content:center; gap:6px; min-height:34px; font-size:11.5px; }
      .qi-mask-side .qi-segment button svg { width:15px; height:15px; }
      .qi-mask-control { display:grid; gap:7px; padding:10px; border:1px solid var(--qi-border); border-radius:11px; background:color-mix(in srgb,var(--qi-text) 2.5%,transparent); }
      .qi-mask-control-head { display:flex; align-items:center; gap:8px; }
      .qi-mask-control-head span { flex:1; font-size:11.5px; font-weight:600; }
      .qi-mask-control-head strong { min-width:54px; padding:2px 6px; border-radius:6px; color:var(--qi-accent); background:color-mix(in srgb,var(--qi-accent) 11%,transparent); font-size:10.5px; text-align:right; }
      .qi-mask-range { width:100%; accent-color:var(--qi-accent); cursor:pointer; }
      .qi-mask-range-scale { display:flex; justify-content:space-between; color:var(--qi-muted); font-size:9.5px; }
      .qi-mask-actions { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:7px; }
      .qi-mask-actions .qi-button { height:33px; padding:0 9px; font-size:11px; }
      .qi-mask-actions .qi-button.is-wide { grid-column:1/-1; }
      .qi-mask-actions .qi-button.is-primary { color:#fff; border-color:transparent; background:linear-gradient(135deg,var(--qi-accent),color-mix(in srgb,var(--qi-accent-2) 72%,var(--qi-accent))); box-shadow:0 6px 18px color-mix(in srgb,var(--qi-accent) 25%,transparent); }
      .qi-mask-note { margin-top:auto; padding:9px 10px; border-radius:10px; color:var(--qi-muted); background:var(--qi-subtle); font-size:10.5px; line-height:1.55; }
      .qi-mask-note strong { color:var(--qi-text); }
      .qi-draft-message {
        --qi-accent:#4f8cff;
        --qi-accent-2:#7c5cff;
        --qi-text:var(--codex-plus-text,#f2f3f5);
        --qi-muted:color-mix(in srgb,var(--qi-text) 62%,transparent);
        --qi-border:var(--codex-plus-border,rgba(255,255,255,.13));
        --qi-subtle:color-mix(in srgb,var(--qi-text) 7%,transparent);
        margin:8px 0;
        padding:14px;
        border:1px solid color-mix(in srgb,var(--qi-accent) 34%,var(--qi-border));
        border-radius:16px;
        color:var(--qi-text);
        background:linear-gradient(145deg,color-mix(in srgb,var(--qi-accent) 10%,var(--codex-plus-bg-elevated,#202124)),color-mix(in srgb,var(--qi-accent-2) 6%,var(--codex-plus-bg-elevated,#202124)));
        box-shadow:0 6px 24px rgba(0,0,0,.14);
      }
      .qi-draft-message-head { display:flex; align-items:center; gap:10px; margin-bottom:10px; }
      .qi-draft-message-icon { width:29px; height:29px; display:grid; place-items:center; color:#fff; border-radius:9px; background:linear-gradient(135deg,var(--qi-accent),var(--qi-accent-2)); }
      .qi-draft-message-icon svg { width:17px; height:17px; }
      .qi-draft-message-title { min-width:0; }
      .qi-draft-message-title strong { display:block; font-size:13px; }
      .qi-draft-message-title span { display:block; margin-top:2px; color:var(--qi-muted); font-size:11px; }
      .qi-draft-message-summary { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:9px; }
      .qi-draft-message-chip { padding:4px 8px; border:1px solid var(--qi-border); border-radius:999px; color:var(--qi-muted); background:var(--qi-subtle); font-size:10.5px; }
      .qi-draft-message-prompt { margin-bottom:11px; padding:9px 10px; border-radius:10px; color:var(--qi-muted); background:var(--qi-subtle); font-size:11.5px; line-height:1.5; white-space:pre-wrap; overflow-wrap:anywhere; }
      .qi-draft-message-actions { display:flex; align-items:center; gap:8px; }
      .qi-draft-message .qi-button { height:34px; display:inline-flex; align-items:center; justify-content:center; gap:7px; padding:0 12px; border:1px solid var(--qi-border); border-radius:10px; color:var(--qi-text); background:transparent; font:600 12px/1 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif; white-space:nowrap; cursor:pointer; }
      .qi-draft-message .qi-button:hover { background:var(--qi-subtle); }
      .qi-draft-message .qi-button.is-primary { color:#fff; border-color:transparent; background:linear-gradient(135deg,var(--qi-accent),color-mix(in srgb,var(--qi-accent-2) 72%,var(--qi-accent))); }
      .qi-draft-message .qi-button svg { width:16px; height:16px; }
      .qi-plus-item {
        width:100%;
        min-height:var(--app-menu-item-height, 32px);
        display:flex;
        flex:0 0 auto;
        align-items:center;
        gap:8px;
        padding:0 var(--padding-row-x, 8px);
        border:0;
        border-radius:var(--suggestion-menu-item-radius, var(--radius-xl, 10px));
        background:transparent;
        color:inherit;
        text-align:left;
        transition:background-color .12s ease;
      }
      .qi-plus-item:hover,
      .qi-plus-item.is-active {
        background:color-mix(in srgb, currentColor 9%, transparent) !important;
      }
      .qi-plus-item:focus-visible {
        outline:none;
        background:color-mix(in srgb, currentColor 9%, transparent);
        box-shadow:0 0 0 1px color-mix(in srgb, currentColor 16%, transparent) inset;
      }
      .qi-plus-item:active {
        background:color-mix(in srgb, currentColor 14%, transparent);
      }
      .qi-plus-icon { width:16px; height:16px; flex:0 0 16px; display:grid; place-items:center; color:#6f91ff; }
      .qi-plus-icon svg { width:16px; height:16px; }
      .qi-plus-copy { flex:1; min-width:0; display:flex; align-items:baseline; gap:6px; }
      .qi-plus-title { flex:0 0 auto; font-size:var(--text-sm, .875rem); font-weight:500; }
      .qi-plus-desc { min-width:0; margin:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:color-mix(in srgb,currentColor 56%,transparent); font-size:var(--text-xs, .75rem); }
      [data-mention-list-scroll-area] [data-list-navigation-item="true"].qi-menu-active {
        background:color-mix(in srgb, currentColor 9%, transparent) !important;
      }
      [data-mention-list-scroll-area]:has(#${PLUS_ITEM_ID}.is-active)
        [data-list-navigation-item="true"]:not(#${PLUS_ITEM_ID}) {
        background:transparent !important;
        box-shadow:none !important;
      }
      .qi-codex-action { color:currentColor; }
      @media (max-width: 720px) {
        #${PANEL_ID} { width:calc(100vw - 20px); max-height:76vh; border-radius:14px; }
        .qi-model-grid, .qi-home-grid, .qi-results, .qi-form-grid { grid-template-columns:1fr; }
        .qi-history-card { grid-template-columns:130px minmax(0,1fr); }
        .qi-history-preview { width:130px; height:110px; }
        .qi-summary-row { grid-template-columns:78px minmax(0,1fr) auto; }
        .qi-ref-row { grid-template-columns:78px minmax(0,1fr); }
        .qi-step span:last-child { display:none; }
        .qi-mask-editor { padding:68px 10px 12px; }
        .qi-mask-workspace { grid-template-columns:1fr; grid-template-rows:minmax(260px,1fr) auto; }
        .qi-mask-side { max-height:38vh; }
      }
    `;
    document.head.append(style);
    return () => style.remove();
  }

  function closePanel() {
    state.panelOpen = false;
    panel.hidden = true;
    panel.setAttribute("aria-hidden", "true");
    if (activeConversationKey) {
      openConversationKeys.delete(activeConversationKey);
      conversationPanelStates.delete(activeConversationKey);
    }
  }

  function currentConversationTitle() {
    const button = document.querySelector('header[data-app-shell-titlebar="true"] button');
    return (button?.textContent || "").replace(/\s+/g, " ").trim();
  }

  function fallbackConversationKey() {
    const title = currentConversationTitle();
    return `title:${title || "unknown"}`;
  }

  function migrateConversationKey(oldKey, newKey) {
    if (!oldKey || !newKey || oldKey === newKey) return;
    const snapshot =
      conversationPanelStates.get(oldKey) ||
      (state.panelOpen && activeConversationKey === oldKey ? captureConversationPanelState() : null);
    const wasOpen =
      openConversationKeys.has(oldKey) ||
      Boolean(snapshot) ||
      (state.panelOpen && activeConversationKey === oldKey);
    openConversationKeys.delete(oldKey);
    conversationPanelStates.delete(oldKey);
    if (wasOpen) {
      openConversationKeys.add(newKey);
      if (snapshot) conversationPanelStates.set(newKey, snapshot);
    }

    let pinnedChanged = false;
    for (const result of pinnedResults) {
      if (result?.conversationKey === oldKey) {
        result.conversationKey = newKey;
        pinnedChanged = true;
      }
    }
    if (pinnedChanged) persistPinnedResults();
    const oldDrafts = draftPromptsByConversation.get(oldKey) || [];
    if (oldDrafts.length) {
      const mergedDrafts = [
        ...oldDrafts.map((entry) => ({ ...entry, conversationKey: newKey })),
        ...(draftPromptsByConversation.get(newKey) || []),
      ].sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
      const seenRequests = new Set();
      const dedupedDrafts = mergedDrafts.filter((entry) => {
        const identity = entry.requestKey || entry.draftId;
        if (seenRequests.has(identity)) return false;
        seenRequests.add(identity);
        return true;
      });
      draftPromptsByConversation.set(newKey, dedupedDrafts);
      draftPromptsByConversation.delete(oldKey);
    }
    if (activeGenerationMeta?.conversationKey === oldKey) {
      activeGenerationMeta.conversationKey = newKey;
    }
    if (pendingGenerationMeta?.conversationKey === oldKey) {
      pendingGenerationMeta.conversationKey = newKey;
    }
    if (generationNoticesByConversation.has(oldKey)) {
      generationNoticesByConversation.set(newKey, generationNoticesByConversation.get(oldKey));
      generationNoticesByConversation.delete(oldKey);
    }
    if (activeConversationKey === oldKey) activeConversationKey = newKey;
  }

  function captureConversationPanelState() {
    return {
      stage: state.stage,
      step: state.step,
      historyJobId: historyViewResult?.jobId || "",
      resultBackStage: resultDetailBackStage,
    };
  }

  function saveConversationPanelSnapshot() {
    if (!state.panelOpen) return;
    if (!activeConversationKey) activeConversationKey = fallbackConversationKey();
    openConversationKeys.add(activeConversationKey);
    conversationPanelStates.set(activeConversationKey, captureConversationPanelState());
  }

  function restoreConversationPanelState(snapshot) {
    if (!snapshot) {
      state.stage = "home";
      state.step = 0;
      historyViewResult = null;
      resultDetailBackStage = "home";
      return;
    }
    state.stage = snapshot.stage || "home";
    state.step = snapshot.step ?? 0;
    historyViewResult = snapshot.historyJobId ? findKnownResult(snapshot.historyJobId) : null;
    resultDetailBackStage =
      snapshot.resultBackStage || (snapshot.historyJobId ? "history" : "home");
    if (state.stage === "result" && !historyViewResult) {
      state.stage = "home";
      resultDetailBackStage = "home";
    }
  }

  function syncActiveConversation(nextKey) {
    if (!nextKey || nextKey === activeConversationKey) return;
    if (activeConversationKey && state.panelOpen) {
      openConversationKeys.add(activeConversationKey);
      conversationPanelStates.set(activeConversationKey, captureConversationPanelState());
    }
    activeConversationKey = nextKey;
    closeImageViewer();
    if (!openConversationKeys.has(nextKey)) {
      state.panelOpen = false;
      panel.hidden = true;
      panel.setAttribute("aria-hidden", "true");
      paintResultSlot();
      return;
    }
    restoreConversationPanelState(conversationPanelStates.get(nextKey));
    state.panelOpen = true;
    panel.hidden = false;
    panel.removeAttribute("aria-hidden");
    renderPanel();
    positionPanel();
    paintResultSlot();
    void refreshStatus();
    if (state.stage === "home") void refreshHistory();
    if (state.stage === "history") void refreshHistory().then(() => hydrateHistoryPreviews());
  }

  function noteConversationId(conversationId) {
    if (!conversationId) return;
    const sessionKey = `session:${conversationId}`;
    const title = currentConversationTitle();
    if (title) conversationKeyByTitle.set(title, sessionKey);
    if (!activeConversationKey) {
      activeConversationKey = sessionKey;
      return;
    }
    if (activeConversationKey === `title:${title}`) {
      migrateConversationKey(activeConversationKey, sessionKey);
      return;
    }
    syncActiveConversation(sessionKey);
  }

  function syncConversationScopeFromDom() {
    const title = currentConversationTitle();
    if (!title || title === lastConversationTitle) return;
    lastConversationTitle = title;
    syncActiveConversation(conversationKeyByTitle.get(title) || `title:${title}`);
  }

  function draftSizeLabel(draft) {
    if (draft.sizePreset === "custom") return `${draft.customWidth} × ${draft.customHeight}`;
    const preset = PAGE_SIZE_PRESETS.find((item) => item.value === draft.sizePreset);
    return preset ? preset.label.replace(/^.*·\s*/, "") : "自动";
  }

  function applyDraftToState(draft) {
    state.modelId = draft.modelId;
    state.mode = draft.mode;
    state.sizePreset = draft.sizePreset || "auto";
    state.customWidth = draft.customWidth || 1024;
    state.customHeight = draft.customHeight || 1024;
    state.n = draft.n || 1;
    state.promptExtend = draft.promptExtend !== false;
    state.promptExtendMode =
      draft.promptExtendMode ||
      MODELS.find((model) => model.id === draft.modelId)?.defaultPromptExtendMode ||
      "direct";
    state.enableThinking = draft.enableThinking === true;
    state.negativePrompt = draft.negativePrompt || "";
    state.forceRgba = draft.forceRgba === true;
    state.consistentEdit = draft.consistentEdit === true;
    state.seed = draft.seed || "";
    state.watermark = draft.watermark === true;
    state.prompt = draft.prompt || "";
    for (const reference of state.references) {
      if (String(reference?.previewUrl || "").startsWith("blob:")) {
        URL.revokeObjectURL(reference.previewUrl);
      }
    }
    state.references = Array.isArray(draft.references)
      ? draft.references.map((reference) => ({ ...reference }))
      : [];
    state.stage = "summary";
    historyViewResult = null;
    normalizeState();
    persistDraft();
  }

  function draftConversationKey() {
    syncConversationScopeFromDom();
    if (!activeConversationKey) activeConversationKey = fallbackConversationKey();
    return activeConversationKey;
  }

  function removeDraftPrompt(draftId) {
    const key = draftConversationKey();
    const remaining = (draftPromptsByConversation.get(key) || []).filter((entry) => entry.draftId !== draftId);
    if (remaining.length) draftPromptsByConversation.set(key, remaining);
    else draftPromptsByConversation.delete(key);
    paintResultSlot();
  }

  function handleDraftPrepared(payload) {
    if (!payload?.draft?.draftId && !payload?.draftId) return;
    const conversationKey = draftConversationKey();
    const turnKey = latestTurnKeyFromDom();
    if (!turnKey) return;
    const requestKey = payload.requestKey || payload.draft?.requestKey || "";
    const entry = {
      draftId: payload.draftId || payload.draft.draftId,
      requestKey,
      createdAt: payload.createdAt || new Date().toISOString(),
      conversationKey,
      turnKey,
      draft: payload.draft,
      summary: payload.summary || {},
    };
    const list = draftPromptsByConversation.get(conversationKey) || [];
    draftPromptsByConversation.set(
      conversationKey,
      [
        entry,
        ...list.filter(
          (item) =>
            item.draftId !== entry.draftId &&
            (!requestKey || item.requestKey !== requestKey),
        ),
      ].slice(0, 100),
    );
    paintResultSlot();
  }

  async function generatePreparedDraft(entry) {
    if (activeJobId || launchPending) {
      ctx.toast("当前已有生成请求正在运行，请稍后再试", { type: "warn" });
      return;
    }
    applyDraftToState(entry.draft);
    removeDraftPrompt(entry.draftId);
    ctx.toast("已开始直接生成图片", { type: "info" });
    await startGeneration();
  }

  function editPreparedDraft(entry) {
    applyDraftToState(entry.draft);
    removeDraftPrompt(entry.draftId);
    openPanel({ stage: "summary" });
  }

  function createDraftMessageCard(entry) {
    const draft = entry.draft;
    const model = MODELS.find((item) => item.id === draft.modelId);
    const promptPreview =
      draft.prompt.length > 420 ? `${draft.prompt.slice(0, 420)}…` : draft.prompt;
    const chips = [
      model?.name || draft.modelId,
      draft.mode === "image-edit" ? "图像编辑" : "文生图",
      draftSizeLabel(draft),
      `${draft.n || 1} 张`,
      draft.mode === "image-edit" ? `${draft.references?.length || 0} 张参考图` : "无参考图",
    ];
    if (draft.promptExtend) chips.push(`改写：${draft.promptExtendMode === "agent" ? "Agent" : "Direct"}`);
    if (draft.enableThinking) chips.push("思考模式");
    if (draft.forceRgba) chips.push("透明 PNG");
    if (draft.consistentEdit) chips.push("持续编辑");
    if (draft.watermark) chips.push("水印");
    if (draft.mode === "image-edit" && entry.summary?.transport) {
      chips.push(
        entry.summary.transport === "temporary-file-service"
          ? "临时文件回退"
          : "直接内联",
      );
    }
    const direct = button("直接生成", "qi-button is-primary", () => void generatePreparedDraft(entry), {
      icon: "spark",
    });
    const edit = button("查看并修改", "qi-button", () => editPreparedDraft(entry), {
      icon: "edit",
    });
    const card = h("section", { className: "qi-draft-message" }, [
      h("div", { className: "qi-draft-message-head" }, [
        h("div", { className: "qi-draft-message-icon" }, icon("spark")),
        h("div", { className: "qi-draft-message-title" }, [
          h("strong", { text: "AI 已填写 Qwen Image 参数" }),
          h("span", { text: "请选择直接生成，或在插件界面继续检查并修改。" }),
        ]),
      ]),
      h(
        "div",
        { className: "qi-draft-message-summary" },
        chips.map((text) => h("span", { className: "qi-draft-message-chip", text })),
      ),
      h("div", { className: "qi-draft-message-prompt", text: promptPreview }),
      h("div", { className: "qi-draft-message-actions" }, [edit, direct]),
    ]);
    card.setAttribute("data-qi-draft-id", entry.draftId);
    if (entry.requestKey) card.setAttribute("data-qi-request-key", entry.requestKey);
    card.setAttribute("data-qi-draft-turn", entry.turnKey);
    return card;
  }

  function closeImageViewer() {
    imageViewer.hidden = true;
    viewerActiveImage?.classList.remove("is-dragging");
    viewerActiveImage = null;
  }

  function applyViewerTransform() {
    if (viewerActiveImage) {
      viewerActiveImage.style.transform = `translate3d(${viewerPanX}px, ${viewerPanY}px, 0) scale(${viewerZoom})`;
    }
    const caption = imageViewer.querySelector(".qi-viewer-caption");
    if (caption) {
      caption.textContent = `${viewerCaptionBase} · ${Math.round(viewerZoom * 100)}%`;
    }
  }

  function openImageViewer(result, index, source) {
    const image = result?.images?.[index];
    if (!image) return;
    imageViewer.innerHTML = "";
    const imageElement = h("img", {
      className: "qi-viewer-image",
      attrs: {
        src: source || image.localDataUrl || image.sourceUrl || "",
        alt: `生成结果 ${index + 1}`,
      },
    });
    imageElement.draggable = false;
    viewerZoom = 1;
    viewerPanX = 0;
    viewerPanY = 0;
    viewerActiveImage = imageElement;
    viewerCaptionBase =
      image.width && image.height
        ? `图 ${index + 1} · ${image.width} × ${image.height}`
        : `图 ${index + 1}`;
    const close = buttonIcon("close", "关闭图片预览", "qi-viewer-close", closeImageViewer);
    const caption = h("div", {
      className: "qi-viewer-caption",
      text: `${viewerCaptionBase} · 100%`,
    });
    imageViewer.append(h("div", { className: "qi-viewer-frame" }, imageElement), close, caption);
    imageViewer.hidden = false;
    let dragging = false;
    let dragPointerId = null;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragPanX = 0;
    let dragPanY = 0;
    imageElement.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || viewerZoom <= 1) return;
      event.preventDefault();
      dragging = true;
      dragPointerId = event.pointerId;
      dragStartX = event.clientX;
      dragStartY = event.clientY;
      dragPanX = viewerPanX;
      dragPanY = viewerPanY;
      imageElement.setPointerCapture?.(event.pointerId);
      imageElement.classList.add("is-dragging");
    });
    imageElement.addEventListener("pointermove", (event) => {
      if (!dragging || event.pointerId !== dragPointerId) return;
      viewerPanX = dragPanX + event.clientX - dragStartX;
      viewerPanY = dragPanY + event.clientY - dragStartY;
      applyViewerTransform();
    });
    const stopDragging = (event) => {
      if (!dragging || (event.pointerId !== undefined && event.pointerId !== dragPointerId)) return;
      dragging = false;
      dragPointerId = null;
      imageElement.classList.remove("is-dragging");
    };
    imageElement.addEventListener("pointerup", stopDragging);
    imageElement.addEventListener("pointercancel", stopDragging);
    imageElement.addEventListener("lostpointercapture", stopDragging);
    if (!image.localDataUrl) {
      void ctx.backend.call("getPreview", { jobId: result.jobId, index }).then((data) => {
        image.localDataUrl = data.dataUrl;
        if (imageViewer.contains(imageElement)) imageElement.src = data.dataUrl;
      }).catch(() => {});
    }
  }

  function clampNumber(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function supportedMaskFile(file) {
    if (!file) return false;
    const acceptedMime = new Set([
      "image/png",
      "image/jpeg",
      "image/webp",
      "image/bmp",
      "image/x-ms-bmp",
    ]);
    return acceptedMime.has(String(file.type || "").toLowerCase()) || MASK_IMAGE_EXTENSIONS.test(file.name || "");
  }

  function maskSizeLimit() {
    if (!maskImageWidth || !maskImageHeight) return 512;
    return Math.max(64, Math.min(2048, Math.floor(Math.min(maskImageWidth, maskImageHeight) / 2)));
  }

  function currentMaskBrushSize() {
    return maskTool === "eraser" ? maskEraserSize : maskBrushSize;
  }

  function updateMaskControls() {
    const hasImage = Boolean(maskBitmapCanvas && maskImageWidth && maskImageHeight);
    const sizeMax = maskSizeLimit();
    maskBrushSize = clampNumber(Number.parseInt(maskBrushSize, 10) || 1, 1, sizeMax);
    maskEraserSize = clampNumber(Number.parseInt(maskEraserSize, 10) || 1, 1, sizeMax);

    if (maskBrushRange) {
      maskBrushRange.max = String(sizeMax);
      maskBrushRange.value = String(maskBrushSize);
      maskBrushRange.disabled = !hasImage || maskHistoryBusy;
    }
    if (maskEraserRange) {
      maskEraserRange.max = String(sizeMax);
      maskEraserRange.value = String(maskEraserSize);
      maskEraserRange.disabled = !hasImage || maskHistoryBusy;
    }
    if (maskBrushValue) maskBrushValue.textContent = `${Math.round(maskBrushSize)} px`;
    if (maskEraserValue) maskEraserValue.textContent = `${Math.round(maskEraserSize)} px`;
    maskBrushModeButton?.classList.toggle("is-selected", maskTool === "brush");
    maskEraserModeButton?.classList.toggle("is-selected", maskTool === "eraser");
    if (maskBrushModeButton) maskBrushModeButton.disabled = !hasImage || maskHistoryBusy;
    if (maskEraserModeButton) maskEraserModeButton.disabled = !hasImage || maskHistoryBusy;
    if (maskUndoButton) maskUndoButton.disabled = !hasImage || maskHistoryBusy || !maskUndoStack.length;
    if (maskRedoButton) maskRedoButton.disabled = !hasImage || maskHistoryBusy || !maskRedoStack.length;
    if (maskClearButton) maskClearButton.disabled = !hasImage || maskHistoryBusy;
    if (maskDownloadButton) {
      maskDownloadButton.disabled = !hasImage || maskHistoryBusy || maskDownloadBusy;
    }
    maskCursor?.classList.toggle("is-eraser", maskTool === "eraser");
  }

  function setMaskTool(tool) {
    if (!maskBitmapCanvas || maskHistoryBusy) return;
    maskTool = tool === "eraser" ? "eraser" : "brush";
    updateMaskControls();
  }

  function updateMaskCursor(event) {
    if (!maskCursor || !maskEditorCanvas || maskEditor.hidden || !maskImageWidth) return;
    const canvasRect = maskEditorCanvas.getBoundingClientRect();
    const stageRect = maskStage.getBoundingClientRect();
    if (!canvasRect.width || !canvasRect.height) {
      maskCursor.hidden = true;
      return;
    }
    const inside =
      event.clientX >= canvasRect.left &&
      event.clientX <= canvasRect.right &&
      event.clientY >= canvasRect.top &&
      event.clientY <= canvasRect.bottom;
    if (!inside && !maskStroke) {
      maskCursor.hidden = true;
      return;
    }
    const size = Math.max(4, currentMaskBrushSize() * (canvasRect.width / maskImageWidth));
    maskCursor.hidden = false;
    maskCursor.style.left = `${event.clientX - stageRect.left}px`;
    maskCursor.style.top = `${event.clientY - stageRect.top}px`;
    maskCursor.style.width = `${size}px`;
    maskCursor.style.height = `${size}px`;
  }

  function fitMaskCanvas() {
    if (maskEditor.hidden || !maskWorkspace || maskWorkspace.hidden || !maskImageWidth || !maskImageHeight) return;
    const stageRect = maskStage.getBoundingClientRect();
    const availableWidth = Math.max(80, stageRect.width - 28);
    const availableHeight = Math.max(80, stageRect.height - 28);
    const scale = Math.min(availableWidth / maskImageWidth, availableHeight / maskImageHeight, 3);
    maskEditorCanvas.style.width = `${Math.max(1, Math.floor(maskImageWidth * scale))}px`;
    maskEditorCanvas.style.height = `${Math.max(1, Math.floor(maskImageHeight * scale))}px`;
    if (maskCursor) maskCursor.hidden = true;
  }

  function redrawMaskDisplayRegion(x, y, width, height) {
    if (!maskEditorContext || !maskSourceCanvas || !maskBitmapCanvas) return;
    const left = Math.max(0, Math.floor(x));
    const top = Math.max(0, Math.floor(y));
    const right = Math.min(maskImageWidth, Math.ceil(x + width));
    const bottom = Math.min(maskImageHeight, Math.ceil(y + height));
    const regionWidth = right - left;
    const regionHeight = bottom - top;
    if (regionWidth <= 0 || regionHeight <= 0) return;
    maskEditorContext.save();
    maskEditorContext.beginPath();
    maskEditorContext.rect(left, top, regionWidth, regionHeight);
    maskEditorContext.clip();
    maskEditorContext.globalAlpha = 1;
    maskEditorContext.drawImage(
      maskSourceCanvas,
      left,
      top,
      regionWidth,
      regionHeight,
      left,
      top,
      regionWidth,
      regionHeight,
    );
    maskEditorContext.globalAlpha = MASK_OVERLAY_ALPHA;
    maskEditorContext.drawImage(
      maskBitmapCanvas,
      left,
      top,
      regionWidth,
      regionHeight,
      left,
      top,
      regionWidth,
      regionHeight,
    );
    maskEditorContext.restore();
  }

  function renderMaskDisplay() {
    if (!maskEditorContext || !maskImageWidth || !maskImageHeight) return;
    redrawMaskDisplayRegion(0, 0, maskImageWidth, maskImageHeight);
  }

  function pushMaskUndoSnapshot() {
    if (!maskBitmapCanvas || maskHistoryBusy) return;
    maskUndoStack.push(maskBitmapCanvas.toDataURL("image/png"));
    if (maskUndoStack.length > MASK_HISTORY_LIMIT) maskUndoStack.shift();
    maskRedoStack.length = 0;
    updateMaskControls();
  }

  function maskPointFromPointer(event) {
    const rect = maskEditorCanvas.getBoundingClientRect();
    return {
      x: clampNumber(((event.clientX - rect.left) / rect.width) * maskImageWidth, 0, maskImageWidth),
      y: clampNumber(((event.clientY - rect.top) / rect.height) * maskImageHeight, 0, maskImageHeight),
    };
  }

  function paintMaskSegment(from, to) {
    if (!maskBitmapContext || !maskBitmapCanvas) return;
    const size = currentMaskBrushSize();
    const color = maskTool === "eraser" ? "#000000" : "#ffffff";
    maskBitmapContext.save();
    maskBitmapContext.strokeStyle = color;
    maskBitmapContext.fillStyle = color;
    maskBitmapContext.lineWidth = size;
    maskBitmapContext.lineCap = "round";
    maskBitmapContext.lineJoin = "round";
    maskBitmapContext.beginPath();
    maskBitmapContext.moveTo(from.x, from.y);
    if (Math.abs(to.x - from.x) < 0.01 && Math.abs(to.y - from.y) < 0.01) {
      maskBitmapContext.lineTo(to.x + 0.01, to.y);
    } else {
      maskBitmapContext.lineTo(to.x, to.y);
    }
    maskBitmapContext.stroke();
    maskBitmapContext.restore();
    const pad = size / 2 + 3;
    redrawMaskDisplayRegion(
      Math.min(from.x, to.x) - pad,
      Math.min(from.y, to.y) - pad,
      Math.abs(to.x - from.x) + pad * 2,
      Math.abs(to.y - from.y) + pad * 2,
    );
  }

  function startMaskStroke(event) {
    if (
      event.button !== 0 ||
      !maskBitmapCanvas ||
      maskHistoryBusy ||
      maskDownloadBusy
    ) {
      return;
    }
    event.preventDefault();
    const point = maskPointFromPointer(event);
    pushMaskUndoSnapshot();
    maskStroke = {
      pointerId: event.pointerId,
      last: point,
    };
    maskEditorCanvas.setPointerCapture?.(event.pointerId);
    paintMaskSegment(point, point);
    updateMaskCursor(event);
  }

  function moveMaskStroke(event) {
    updateMaskCursor(event);
    if (!maskStroke || maskStroke.pointerId !== event.pointerId || maskHistoryBusy) return;
    event.preventDefault();
    const samples = event.getCoalescedEvents?.() || [];
    const events = samples.length ? samples : [event];
    for (const sample of events) {
      const point = maskPointFromPointer(sample);
      paintMaskSegment(maskStroke.last, point);
      maskStroke.last = point;
    }
  }

  function finishMaskStroke(event) {
    if (!maskStroke || maskStroke.pointerId !== event.pointerId) return;
    if (maskEditorCanvas.hasPointerCapture?.(event.pointerId)) {
      maskEditorCanvas.releasePointerCapture(event.pointerId);
    }
    maskStroke = null;
    renderMaskDisplay();
    updateMaskCursor(event);
  }

  function restoreMaskSnapshot(snapshot) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        maskBitmapContext.fillStyle = "#000000";
        maskBitmapContext.fillRect(0, 0, maskImageWidth, maskImageHeight);
        maskBitmapContext.drawImage(image, 0, 0, maskImageWidth, maskImageHeight);
        renderMaskDisplay();
        resolve();
      };
      image.onerror = () => reject(new Error("蒙版历史快照读取失败"));
      image.src = snapshot;
    });
  }

  async function undoMaskStroke() {
    if (!maskBitmapCanvas || maskHistoryBusy || !maskUndoStack.length) return;
    maskHistoryBusy = true;
    updateMaskControls();
    const current = maskBitmapCanvas.toDataURL("image/png");
    const target = maskUndoStack.pop();
    try {
      maskRedoStack.push(current);
      if (maskRedoStack.length > MASK_HISTORY_LIMIT) maskRedoStack.shift();
      await restoreMaskSnapshot(target);
    } catch (error) {
      maskUndoStack.push(target);
      ctx.toast(error?.message || "撤销失败", { type: "error" });
    } finally {
      maskHistoryBusy = false;
      updateMaskControls();
    }
  }

  async function redoMaskStroke() {
    if (!maskBitmapCanvas || maskHistoryBusy || !maskRedoStack.length) return;
    maskHistoryBusy = true;
    updateMaskControls();
    const current = maskBitmapCanvas.toDataURL("image/png");
    const target = maskRedoStack.pop();
    try {
      maskUndoStack.push(current);
      if (maskUndoStack.length > MASK_HISTORY_LIMIT) maskUndoStack.shift();
      await restoreMaskSnapshot(target);
    } catch (error) {
      maskRedoStack.push(target);
      ctx.toast(error?.message || "重做失败", { type: "error" });
    } finally {
      maskHistoryBusy = false;
      updateMaskControls();
    }
  }

  function clearMaskCanvas() {
    if (!maskBitmapCanvas || maskHistoryBusy || maskDownloadBusy) return;
    pushMaskUndoSnapshot();
    maskBitmapContext.fillStyle = "#000000";
    maskBitmapContext.fillRect(0, 0, maskImageWidth, maskImageHeight);
    renderMaskDisplay();
    updateMaskControls();
  }

  function binaryMaskDataUrl() {
    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = maskImageWidth;
    exportCanvas.height = maskImageHeight;
    const exportContext = exportCanvas.getContext("2d", { alpha: false });
    const pixels = maskBitmapContext.getImageData(0, 0, maskImageWidth, maskImageHeight);
    const data = pixels.data;
    for (let index = 0; index < data.length; index += 4) {
      const value = data[index] >= 128 ? 255 : 0;
      data[index] = value;
      data[index + 1] = value;
      data[index + 2] = value;
      data[index + 3] = 255;
    }
    exportContext.putImageData(pixels, 0, 0);
    return exportCanvas.toDataURL("image/png");
  }

  async function downloadMaskPng() {
    if (!maskBitmapCanvas || maskHistoryBusy || maskDownloadBusy) return;
    maskDownloadBusy = true;
    updateMaskControls();
    try {
      const dataUrl = binaryMaskDataUrl();
      const saved = await ctx.backend.call("saveMask", { dataUrl });
      if (maskStatusLabel) maskStatusLabel.textContent = `已保存：${saved.path}`;
      ctx.toast(`蒙版已保存：${saved.path}`, { type: "success" });
    } catch (error) {
      if (maskStatusLabel) maskStatusLabel.textContent = error?.message || "保存蒙版失败";
      ctx.toast(error?.message || "保存蒙版失败", { type: "error" });
    } finally {
      maskDownloadBusy = false;
      updateMaskControls();
    }
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("读取图片文件失败"));
      reader.readAsDataURL(file);
    });
  }

  function decodeImageDataUrl(dataUrl) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("无法解码所选图片，请检查文件格式"));
      image.src = dataUrl;
    });
  }

  async function loadMaskFile(file) {
    if (!supportedMaskFile(file)) {
      ctx.toast("请选择 PNG、JPG、WebP 或 BMP 图片", { type: "warn" });
      return;
    }
    if (file.size > MASK_MAX_FILE_BYTES) {
      ctx.toast("图片文件不能超过 50 MB", { type: "warn" });
      return;
    }
    const token = ++maskLoadToken;
    if (maskStatusLabel) maskStatusLabel.textContent = "正在读取图片…";
    try {
      const dataUrl = await fileToDataUrl(file);
      const image = await decodeImageDataUrl(dataUrl);
      if (token !== maskLoadToken) return;
      const width = image.naturalWidth || image.width;
      const height = image.naturalHeight || image.height;
      if (!width || !height) throw new Error("图片尺寸无效");
      if (width * height > MASK_MAX_PIXELS) {
        throw new Error("图片像素总量超过 5000 万，当前设备无法安全创建原尺寸蒙版");
      }

      maskSourceCanvas = document.createElement("canvas");
      maskSourceCanvas.width = width;
      maskSourceCanvas.height = height;
      maskSourceContext = maskSourceCanvas.getContext("2d", { alpha: false });
      maskSourceContext.drawImage(image, 0, 0, width, height);

      maskBitmapCanvas = document.createElement("canvas");
      maskBitmapCanvas.width = width;
      maskBitmapCanvas.height = height;
      maskBitmapContext = maskBitmapCanvas.getContext("2d", { alpha: false });
      maskBitmapContext.fillStyle = "#000000";
      maskBitmapContext.fillRect(0, 0, width, height);

      maskEditorCanvas.width = width;
      maskEditorCanvas.height = height;
      maskEditorContext = maskEditorCanvas.getContext("2d", { alpha: false });
      maskImageWidth = width;
      maskImageHeight = height;
      maskImageName = file.name || "未命名图片";
      maskUndoStack.length = 0;
      maskRedoStack.length = 0;
      const minSide = Math.min(width, height);
      maskBrushSize = clampNumber(Math.max(8, Math.round(minSide / 24)), 1, maskSizeLimit());
      maskEraserSize = clampNumber(Math.max(12, Math.round(minSide / 16)), 1, maskSizeLimit());
      maskTool = "brush";
      maskStroke = null;
      maskEmptyView.hidden = true;
      maskWorkspace.hidden = false;
      maskFileNameLabel.textContent = maskImageName;
      maskDimensionsLabel.textContent = `${width} × ${height} px`;
      maskStatusLabel.textContent = "画布已就绪 · 画笔默认绘制白色蒙版";
      renderMaskDisplay();
      updateMaskControls();
      ctx.setTimeout(fitMaskCanvas, 30);
      ctx.toast("图片已载入，可以开始绘制蒙版", { type: "success" });
    } catch (error) {
      if (token !== maskLoadToken) return;
      const message = error?.message || "读取图片失败";
      if (maskStatusLabel) maskStatusLabel.textContent = message;
      ctx.toast(message, { type: "error" });
    } finally {
      if (maskFileInput) maskFileInput.value = "";
    }
  }

  function openMaskEditor() {
    closeImageViewer();
    maskEditor.hidden = false;
    if (maskWorkspace && !maskWorkspace.hidden) ctx.setTimeout(fitMaskCanvas, 30);
  }

  function closeMaskEditor() {
    if (maskStroke && maskEditorCanvas.hasPointerCapture?.(maskStroke.pointerId)) {
      maskEditorCanvas.releasePointerCapture(maskStroke.pointerId);
    }
    maskStroke = null;
    if (maskCursor) maskCursor.hidden = true;
    maskEditor.classList.remove("is-dragging");
    maskEditor.hidden = true;
  }

  function buildMaskEditor() {
    if (maskEditor.childElementCount) return;
    const closeButton = buttonIcon("close", "关闭蒙版创建", "qi-icon-btn", closeMaskEditor);
    const chooseButton = button("选择图片", "qi-button is-primary", () => maskFileInput?.click(), {
      icon: "upload",
    });
    maskFileInput = h("input", {
      attrs: {
        type: "file",
        accept: ".png,.jpg,.jpeg,.webp,.bmp,image/png,image/jpeg,image/webp,image/bmp",
      },
    });
    maskFileInput.hidden = true;
    maskFileInput.addEventListener("change", () => {
      const file = maskFileInput.files?.[0];
      if (file) void loadMaskFile(file);
    });
    maskEmptyView = h("div", { className: "qi-mask-empty" }, [
      h("div", { className: "qi-mask-empty-icon" }, icon("mask")),
      h("h2", { text: "选择一张图片创建黑白蒙版" }),
      h("p", {
        text: "蒙版画笔会把涂抹区域设为纯白，其他区域保持纯黑；橡皮擦会把擦除区域恢复为纯黑。下载结果始终与源图尺寸完全一致。",
      }),
      chooseButton,
      h("span", { className: "qi-mask-empty-note", text: "支持 PNG、JPG、WebP、BMP · 图片只在本地处理" }),
    ]);

    maskEditorCanvas = h("canvas", {
      className: "qi-mask-editor-canvas",
      ariaLabel: "蒙版绘制画布",
    });
    maskCursor = h("div", { className: "qi-mask-cursor" });
    maskCursor.hidden = true;
    maskStage = h("div", { className: "qi-mask-stage" }, [
      maskEditorCanvas,
      maskCursor,
      h("span", { className: "qi-mask-stage-badge", text: "编辑视图：源图 + 半透明蒙版 · 下载：严格黑白 PNG" }),
    ]);
    maskEditorCanvas.addEventListener("pointerdown", startMaskStroke);
    maskEditorCanvas.addEventListener("pointermove", moveMaskStroke);
    maskEditorCanvas.addEventListener("pointerup", finishMaskStroke);
    maskEditorCanvas.addEventListener("pointercancel", finishMaskStroke);
    maskEditorCanvas.addEventListener("pointerleave", (event) => {
      if (!maskStroke) updateMaskCursor({ ...event, clientX: -1, clientY: -1 });
    });

    maskBrushModeButton = h("button", { type: "button", className: "is-selected" }, [
      icon("brush"),
      h("span", { text: "蒙版画笔" }),
    ]);
    maskEraserModeButton = h("button", { type: "button" }, [
      icon("eraser"),
      h("span", { text: "蒙版橡皮擦" }),
    ]);
    maskBrushModeButton.addEventListener("click", () => setMaskTool("brush"));
    maskEraserModeButton.addEventListener("click", () => setMaskTool("eraser"));

    maskBrushRange = h("input", {
      className: "qi-mask-range",
      attrs: { type: "range", min: 1, max: 512, step: 1, value: maskBrushSize },
    });
    maskEraserRange = h("input", {
      className: "qi-mask-range",
      attrs: { type: "range", min: 1, max: 512, step: 1, value: maskEraserSize },
    });
    maskBrushValue = h("strong", { text: `${maskBrushSize} px` });
    maskEraserValue = h("strong", { text: `${maskEraserSize} px` });
    maskBrushRange.addEventListener("input", () => {
      maskBrushSize = Number.parseInt(maskBrushRange.value, 10) || 1;
      updateMaskControls();
    });
    maskEraserRange.addEventListener("input", () => {
      maskEraserSize = Number.parseInt(maskEraserRange.value, 10) || 1;
      updateMaskControls();
    });

    maskUndoButton = button("撤销", "qi-button", () => void undoMaskStroke(), { icon: "undo" });
    maskRedoButton = button("重做", "qi-button", () => void redoMaskStroke(), { icon: "redo" });
    maskClearButton = button("清空", "qi-button is-danger", clearMaskCanvas, { icon: "trash" });
    maskDownloadButton = button("下载蒙版 PNG", "qi-button is-primary is-wide", () => void downloadMaskPng(), {
      icon: "download",
    });
    const replaceButton = button("更换图片", "qi-button", () => maskFileInput.click(), { icon: "image" });

    maskFileNameLabel = h("strong", { text: "未选择图片" });
    maskDimensionsLabel = h("span", { text: "—" });
    maskStatusLabel = h("span", { text: "请选择一个本地图片文件" });

    const side = h("aside", { className: "qi-mask-side" }, [
      h("div", { className: "qi-mask-side-section" }, [
        h("div", { className: "qi-mask-side-title", text: "当前图片" }),
        h("div", { className: "qi-mask-file" }, [
          maskFileNameLabel,
          maskDimensionsLabel,
          maskStatusLabel,
        ]),
      ]),
      h("div", { className: "qi-mask-side-section" }, [
        h("div", { className: "qi-mask-side-title", text: "绘制工具" }),
        h("div", { className: "qi-segment" }, [maskBrushModeButton, maskEraserModeButton]),
      ]),
      h("div", { className: "qi-mask-side-section" }, [
        h("div", { className: "qi-mask-side-title", text: "工具粗细（源图像素）" }),
        h("div", { className: "qi-mask-control" }, [
          h("div", { className: "qi-mask-control-head" }, [
            h("span", { text: "蒙版画笔" }),
            maskBrushValue,
          ]),
          maskBrushRange,
          h("div", { className: "qi-mask-range-scale" }, [
            h("span", { text: "1 px" }),
            h("span", { text: "最大随图片尺寸调整" }),
          ]),
        ]),
        h("div", { className: "qi-mask-control" }, [
          h("div", { className: "qi-mask-control-head" }, [
            h("span", { text: "蒙版橡皮擦" }),
            maskEraserValue,
          ]),
          maskEraserRange,
          h("div", { className: "qi-mask-range-scale" }, [
            h("span", { text: "1 px" }),
            h("span", { text: "最大随图片尺寸调整" }),
          ]),
        ]),
      ]),
      h("div", { className: "qi-mask-side-section" }, [
        h("div", { className: "qi-mask-side-title", text: "操作" }),
        h("div", { className: "qi-mask-actions" }, [
          maskUndoButton,
          maskRedoButton,
          maskClearButton,
          replaceButton,
          maskDownloadButton,
        ]),
      ]),
      h("div", { className: "qi-mask-note" }, [
        h("strong", { text: "输出说明：" }),
        " 白色代表选中，黑色代表排除。编辑画面为便于对照的半透明叠加，下载文件为原尺寸、不透明的纯黑纯白 PNG。",
      ]),
    ]);
    maskWorkspace = h("div", { className: "qi-mask-workspace" }, [maskStage, side]);
    maskWorkspace.hidden = true;

    const header = h("div", { className: "qi-mask-header" }, [
      h("div", { className: "qi-mask-brand" }, icon("mask")),
      h("div", {}, [
        h("div", { className: "qi-mask-title", text: "蒙版创建" }),
        h("div", { className: "qi-mask-subtitle", text: "本地绘制黑白蒙版 · 输出与源图同尺寸 PNG" }),
      ]),
      h("div", { className: "qi-spacer" }),
      closeButton,
    ]);
    const main = h("div", { className: "qi-mask-main" }, [maskEmptyView, maskWorkspace]);
    maskEditor.append(header, main, maskFileInput);

    maskEditor.addEventListener("dragover", (event) => {
      if (![...(event.dataTransfer?.types || [])].includes("Files")) return;
      event.preventDefault();
      maskEditor.classList.add("is-dragging");
    });
    maskEditor.addEventListener("dragleave", (event) => {
      if (!maskEditor.contains(event.relatedTarget)) maskEditor.classList.remove("is-dragging");
    });
    maskEditor.addEventListener("drop", (event) => {
      if (![...(event.dataTransfer?.types || [])].includes("Files")) return;
      event.preventDefault();
      maskEditor.classList.remove("is-dragging");
      const file = [...(event.dataTransfer?.files || [])].find(supportedMaskFile);
      if (file) void loadMaskFile(file);
      else ctx.toast("请选择 PNG、JPG、WebP 或 BMP 图片", { type: "warn" });
    });
    updateMaskControls();
  }

  function positionPanel() {
    if (panel.hidden) return;
    const composer =
      document.querySelector("[data-composer-layout]") ||
      document.querySelector("[data-composer-input]") ||
      document.querySelector("[data-codex-composer]");
    const rect = composer?.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const width = Math.min(780, Math.max(340, viewportWidth - 24));
    let left = rect ? rect.left + rect.width / 2 - width / 2 : viewportWidth / 2 - width / 2;
    left = Math.max(12, Math.min(viewportWidth - width - 12, left));
    const bottom = rect ? Math.max(112, viewportHeight - rect.top + 12) : 132;
    const height = Math.min(760, Math.max(360, viewportHeight - bottom - 72));
    panel.style.left = `${Math.round(left)}px`;
    panel.style.bottom = `${Math.round(bottom)}px`;
    panel.style.width = `${Math.round(width)}px`;
    panel.style.maxHeight = `${Math.round(height)}px`;
  }

  function openPanel(options = {}) {
    syncConversationScopeFromDom();
    if (!activeConversationKey) activeConversationKey = fallbackConversationKey();
    normalizeState();
    if (options.result) {
      historyViewResult = options.result;
      resultDetailBackStage = options.resultBackStage || "home";
    } else if (options.stage === "result" && !options.fromHistory) {
      historyViewResult = null;
      resultDetailBackStage = "home";
    }
    if (options.stage) state.stage = options.stage;
    if (options.step !== undefined) state.step = options.step;
    state.panelOpen = true;
    openConversationKeys.add(activeConversationKey);
    panel.hidden = false;
    panel.removeAttribute("aria-hidden");
    renderPanel();
    saveConversationPanelSnapshot();
    positionPanel();
    void refreshStatus();
    if (state.stage === "history") {
      void refreshHistory().then(() => hydrateHistoryPreviews());
    } else if (state.stage === "home") {
      void refreshHistory();
    }
    if (state.stage === "summary") {
      ctx.setTimeout(() => panel.querySelector("[data-qi-prompt]")?.focus(), 40);
    }
  }

  async function refreshStatus() {
    try {
      connection = await ctx.backend.call("getStatus");
    } catch (error) {
      connection = {
        configured: false,
        endpointMode: "error",
        endpointValid: true,
        endpointError: "",
        region: "cn-beijing",
      };
    }
    if (state.panelOpen) renderPanel();
  }

  function downloadExpiresAt(result) {
    const declared = Date.parse(result?.downloadExpiresAt || "");
    if (Number.isFinite(declared) && declared > 0) return declared;
    const createdAt = Date.parse(result?.createdAt || "");
    return Number.isFinite(createdAt) ? createdAt + RESULT_DOWNLOAD_TTL_MS : 0;
  }

  function validDownloadUrl(value) {
    const text = String(value || "").trim();
    if (!text) return "";
    try {
      const url = new URL(text);
      return url.protocol === "https:" || url.protocol === "http:" ? text : "";
    } catch {
      return "";
    }
  }

  function isDownloadAvailable(result) {
    const expiresAt = downloadExpiresAt(result);
    return Boolean(expiresAt && Date.now() < expiresAt);
  }

  function isPreservedUrlAvailable(entry) {
    const expiresAt = Date.parse(entry?.downloadExpiresAt || "");
    return Boolean(Number.isFinite(expiresAt) && Date.now() < expiresAt);
  }

  function downloadRemainingLabel(result) {
    const remaining = downloadExpiresAt(result) - Date.now();
    if (remaining <= 0) return "下载已过期";
    const hours = Math.floor(remaining / 3600000);
    const minutes = Math.max(0, Math.ceil((remaining % 3600000) / 60000));
    return `下载有效：剩余 ${hours} 小时 ${minutes} 分钟`;
  }

  function preservedUrlRemainingLabel(entry) {
    const remaining = Date.parse(entry?.downloadExpiresAt || "") - Date.now();
    if (remaining <= 0) return "URL 已过期";
    const hours = Math.floor(remaining / 3600000);
    const minutes = Math.max(0, Math.ceil((remaining % 3600000) / 60000));
    return `URL 仍有效：剩余 ${hours} 小时 ${minutes} 分钟`;
  }

  let historyRefreshPromise = null;
  let historyRefreshAll = false;
  let historyLoadMorePromise = null;

  async function loadAllHistoryRecords() {
    const items = [];
    const seen = new Set();
    let offset = 0;
    let total = 0;
    for (let pageNumber = 0; pageNumber < 200; pageNumber += 1) {
      const page = await ctx.backend.call("getHistoryPage", { offset, limit: 500 });
      const pageItems = Array.isArray(page?.items) ? page.items : [];
      for (const item of pageItems) {
        if (!item?.jobId || seen.has(item.jobId)) continue;
        seen.add(item.jobId);
        items.push(item);
      }
      total = Math.max(total, Number(page?.total) || items.length);
      offset += pageItems.length;
      if (!pageItems.length || !page?.hasMore || offset >= total) break;
    }
    return { items, total: Math.max(total, items.length) };
  }

  async function loadPreservedUrls() {
    preservedUrlError = "";
    try {
      const response = await ctx.backend.call("getPreservedUrls");
      preservedUrlEntries = Array.isArray(response?.items) ? response.items : [];
    } catch (error) {
      preservedUrlEntries = [];
      preservedUrlError = error?.message || "读取已保留 URL 失败";
    }
  }

  async function refreshHistory(options = {}) {
    if (historyLoadingMore && historyLoadMorePromise) return historyLoadMorePromise;
    const loadAll = options.all === true || historyManaging;
    if (historyRefreshPromise && historyRefreshAll && !loadAll) return historyRefreshPromise;
    if (historyRefreshPromise) {
      try {
        await historyRefreshPromise;
      } catch {
        // Start the requested refresh mode after the earlier attempt settles.
      }
      if (historyRefreshPromise) return historyRefreshPromise;
    }
    const reset = options.reset === true;
    const desiredLimit = reset
      ? HISTORY_PAGE_SIZE
      : Math.max(HISTORY_PAGE_SIZE, Math.min(500, historyEntries.length));
    historyRefreshPromise = (async () => {
      historyRefreshAll = loadAll;
      historyLoading = true;
      historyError = "";
      try {
        if (loadAll) {
          const complete = await loadAllHistoryRecords();
          historyEntries = complete.items;
          historyTotal = complete.total;
          historyHasMore = false;
        } else {
          const page = await ctx.backend.call("getHistoryPage", {
            offset: 0,
            limit: desiredLimit,
          });
          historyEntries = Array.isArray(page?.items) ? page.items : [];
          historyTotal = Math.max(0, Number(page?.total) || historyEntries.length);
          historyHasMore = Boolean(page?.hasMore);
        }
        const availableIds = new Set(historyEntries.map((entry) => entry?.jobId));
        for (const selectedId of [...historySelectedIds]) {
          if (!availableIds.has(selectedId)) historySelectedIds.delete(selectedId);
        }
        historyLoaded = true;
      } catch (error) {
        historyError = error?.message || "读取生成记录失败";
      } finally {
        historyLoading = false;
      }
    })();
    try {
      await historyRefreshPromise;
    } finally {
      historyRefreshPromise = null;
      historyRefreshAll = false;
    }
    if (state.panelOpen && (state.stage === "home" || state.stage === "history")) renderPanel();
  }

  async function loadMoreHistory() {
    if (historyLoading || historyLoadingMore || !historyHasMore) return;
    if (historyLoadMorePromise) return historyLoadMorePromise;
    historyLoadMorePromise = (async () => {
      historyLoadingMore = true;
      historyError = "";
      renderPanel();
      try {
        const page = await ctx.backend.call("getHistoryPage", {
          offset: historyEntries.length,
          limit: HISTORY_PAGE_SIZE,
        });
        const existingIds = new Set(historyEntries.map((entry) => entry?.jobId));
        const nextEntries = (Array.isArray(page?.items) ? page.items : []).filter(
          (entry) => entry?.jobId && !existingIds.has(entry.jobId),
        );
        historyEntries = [...historyEntries, ...nextEntries];
        historyTotal = Math.max(historyEntries.length, Number(page?.total) || 0);
        historyHasMore = Boolean(page?.hasMore) && historyEntries.length < historyTotal;
        historyLoaded = true;
      } catch (error) {
        historyError = error?.message || "加载更多生成记录失败";
        ctx.toast(historyError, { type: "error" });
      } finally {
        historyLoadingMore = false;
      }
    })();
    try {
      await historyLoadMorePromise;
    } finally {
      historyLoadMorePromise = null;
    }
    if (state.panelOpen && state.stage === "history") renderPanel();
    await hydrateHistoryPreviews();
  }

  async function hydrateHistoryPreviews() {
    for (const entry of historyEntries) {
      const image = entry?.images?.[0];
      if (!image || image.localDataUrl) continue;
      const matching = lastResult?.jobId === entry.jobId ? lastResult.images?.[0] : null;
      if (matching?.localDataUrl) {
        image.localDataUrl = matching.localDataUrl;
        continue;
      }
      try {
        const data = await ctx.backend.call("getPreview", { jobId: entry.jobId, index: 0 });
        image.localDataUrl = data.dataUrl;
        image.fileName = data.fileName;
      } catch {
        // History metadata remains visible even if a local preview file is unavailable.
      }
    }
    if (state.panelOpen && state.stage === "history") renderPanel();
  }

  async function enterHistoryView() {
    state.stage = "history";
    historyManaging = false;
    historySelectedIds.clear();
    deleteConfirmationJobIds = [];
    historyViewResult = null;
    renderPanel();
    await refreshHistory({ reset: !historyLoaded, all: false });
    await Promise.all([hydrateHistoryPreviews(), loadPreservedUrls()]);
    if (state.panelOpen && state.stage === "history") renderPanel();
  }

  async function enterHistoryManagement() {
    historyManaging = true;
    historySelectedIds.clear();
    deleteConfirmationJobIds = [];
    renderPanel();
    await Promise.all([refreshHistory({ all: true }), loadPreservedUrls()]);
    await hydrateHistoryPreviews();
    if (state.panelOpen && state.stage === "history") renderPanel();
  }

  function exitHistoryManagement() {
    historyManaging = false;
    historySelectedIds.clear();
    deleteConfirmationJobIds = [];
    if (state.panelOpen && state.stage === "history") renderPanel();
  }

  function toggleHistorySelection(jobId) {
    if (!historyManaging || !jobId) return;
    if (historySelectedIds.has(jobId)) historySelectedIds.delete(jobId);
    else historySelectedIds.add(jobId);
    renderPanel();
  }

  function toggleSelectAllHistory() {
    if (!historyManaging) return;
    const allIds = historyEntries.map((entry) => entry?.jobId).filter(Boolean);
    const allSelected = allIds.length > 0 && allIds.every((jobId) => historySelectedIds.has(jobId));
    historySelectedIds.clear();
    if (!allSelected) {
      for (const jobId of allIds) historySelectedIds.add(jobId);
    }
    renderPanel();
  }

  function deleteSelectedHistory() {
    if (!historyManaging) return;
    const jobIds = historyEntries
      .map((entry) => entry?.jobId)
      .filter((jobId) => jobId && historySelectedIds.has(jobId));
    if (!jobIds.length) {
      ctx.toast("请先选择要删除的生成记录", { type: "info" });
      return;
    }
    deleteConfirmationJobIds = jobIds;
    renderPanel();
  }

  function cancelDeleteHistory() {
    deleteConfirmationJobIds = [];
    if (state.panelOpen && state.stage === "history") renderPanel();
  }

  async function confirmDeleteHistory() {
    const jobIds = deleteConfirmationJobIds.slice();
    if (!jobIds.length) return;
    try {
      const result = await ctx.backend.call("deleteHistory", { jobIds });
      deleteConfirmationJobIds = [];
      historySelectedIds.clear();
      await Promise.all([
        refreshHistory({ all: true }),
        loadPreservedUrls(),
      ]);
      if (lastResult && result?.deletedIds?.includes(lastResult.jobId)) lastResult = null;
      if (historyViewResult && result?.deletedIds?.includes(historyViewResult.jobId)) {
        historyViewResult = null;
      }
      ctx.toast(
        `已删除 ${result?.deletedCount || jobIds.length} 条记录${
          result?.preservedUrlCount
            ? `，已保留 ${result.preservedUrlCount} 条有效 URL`
            : ""
        }`,
        { type: "success" },
      );
      if (state.panelOpen && state.stage === "history") renderPanel();
    } catch (error) {
      ctx.toast(error?.message || "删除生成记录失败", { type: "error" });
      if (state.panelOpen && state.stage === "history") renderPanel();
    }
  }

  function renderDeleteConfirmation() {
    const count = deleteConfirmationJobIds.length;
    if (!count) return null;
    const backdrop = h("div", { className: "qi-delete-confirm-backdrop" }, [
      h(
        "section",
        {
          className: "qi-delete-confirm",
          ariaLabel: "删除生成记录",
          attrs: { role: "dialog", "aria-modal": "true" },
        },
        [
          h("h3", { text: "删除生成记录" }),
          h("p", {
            text: `将删除选中的 ${count} 条生成记录，并移除对应任务文件夹中的本地结果。若记录含仍在 24 小时有效期内的下载 URL，该 URL 会单独保留；过期 URL 不保留。此操作无法撤销。`,
          }),
          h("div", { className: "qi-delete-confirm-actions" }, [
            button("取消", "qi-button", cancelDeleteHistory),
            button(
              `删除 ${count} 条`,
              "qi-button is-danger",
              () => void confirmDeleteHistory(),
              { icon: "trash" },
            ),
          ]),
        ],
      ),
    ]);
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) cancelDeleteHistory();
    });
    return backdrop;
  }

  function renderHeader() {
    const closeButton = buttonIcon("close", "关闭", "qi-icon-btn", closePanel);
    closeButton.setAttribute("data-qi-close-panel", "true");
    const homeButton =
      ["select", "summary", "result"].includes(state.stage)
        ? button("返回首页", "qi-button qi-header-home", returnToHome, {
            icon: "home",
            title: "退出当前生成流程并返回首页；正在运行的请求会继续",
          })
        : null;
    const header = h("div", { className: "qi-header" }, [
      h("div", { className: "qi-brand" }, icon("spark")),
      h("div", {}, [
        h("div", { className: "qi-title", text: "Qwen Image Studio" }),
        h("div", { className: "qi-subtitle", text: "DashScope 同步生成 · 文生图与多图编辑" }),
      ]),
      h("div", { className: "qi-spacer" }),
      state.stage === "select"
        ? h("div", {
            className: "qi-badge",
            text: `步骤 ${state.step + 1} / 3`,
          })
        : null,
      homeButton,
      closeButton,
    ]);
    return header;
  }

  function renderGenerationNotice() {
    const key = activeConversationKey || fallbackConversationKey();
    const running = generationMetaForConversation(key);
    if (running) {
      const viewProgress = button(
        "查看进度",
        "qi-button",
        () => {
          running.returnedHome = false;
          state.stage = "summary";
          state.step = 2;
          historyViewResult = null;
          renderPanel();
        },
      );
      return h("div", { className: "qi-info-banner qi-generation-banner" }, [
        h("div", { className: "qi-generation-banner-copy" }, [
          h("div", { className: "qi-progress-ring" }),
          h("span", { text: generationStatus || "正在生成图片…" }),
        ]),
        viewProgress,
      ]);
    }

    const notice = generationNoticesByConversation.get(key);
    if (!notice) return null;
    if (notice.type === "error") {
      return h("div", { className: "qi-info-banner qi-generation-banner" }, [
        h("div", { className: "qi-generation-banner-copy" }, [
          icon("warning"),
          h("span", { text: `生成失败：${notice.message}` }),
        ]),
      ]);
    }
    if (notice.result) {
      return h("div", { className: "qi-info-banner qi-generation-banner" }, [
        h("div", { className: "qi-generation-banner-copy" }, [
          icon("check"),
          h("span", { text: "返回首页期间，本次图片已完成生成。" }),
        ]),
        button(
          "查看结果",
          "qi-button",
          () => {
            generationNoticesByConversation.delete(key);
            historyViewResult = notice.result;
            resultDetailBackStage = "home";
            state.stage = "result";
            renderPanel();
            void hydrateSavedImages(notice.result);
          },
        ),
      ]);
    }
    return null;
  }

  function renderHomeBody() {
    const startCard = h("button", { type: "button", className: "qi-home-choice is-primary" }, [
      h("span", { className: "qi-home-choice-icon" }, icon("spark")),
      h("span", { className: "qi-home-choice-copy" }, [
        h("strong", { text: "开始生成" }),
        h("span", { text: "选择 Qwen-Image 模型、生成功能与输出参数" }),
      ]),
      h("span", { className: "qi-home-choice-arrow" }, icon("chevron")),
    ]);
    startCard.addEventListener("click", () => {
      state.stage = "select";
      state.step = 0;
      historyViewResult = null;
      renderPanel();
    });

    const historyCard = h("button", { type: "button", className: "qi-home-choice" }, [
      h("span", { className: "qi-home-choice-icon is-history" }, icon("retry")),
      h("span", { className: "qi-home-choice-copy" }, [
        h("strong", { text: "生成记录" }),
        h("span", {
          text: historyLoaded
            ? historyTotal
              ? `共 ${historyTotal} 条生成结果 · 每次加载 ${HISTORY_PAGE_SIZE} 条`
              : "还没有生成记录"
            : "查看模型、预览图和有效下载入口",
        }),
      ]),
      h("span", { className: "qi-home-choice-arrow" }, icon("chevron")),
    ]);
    historyCard.addEventListener("click", () => void enterHistoryView());

    const maskCard = h("button", { type: "button", className: "qi-home-choice" }, [
      h("span", { className: "qi-home-choice-icon is-mask" }, icon("mask")),
      h("span", { className: "qi-home-choice-copy" }, [
        h("strong", { text: "蒙版创建" }),
        h("span", { text: "选择图片，用画笔和橡皮擦制作原尺寸黑白蒙版" }),
      ]),
      h("span", { className: "qi-home-choice-arrow" }, icon("chevron")),
    ]);
    maskCard.addEventListener("click", openMaskEditor);

    return [
      h("h2", { className: "qi-section-title", text: "Qwen Image Studio" }),
      h("p", {
        className: "qi-section-desc",
        text: "开始图像生成、查看生成记录，或在本地制作可下载的黑白蒙版。",
      }),
      renderGenerationNotice(),
      h("div", { className: "qi-home-grid" }, [startCard, historyCard, maskCard]),
      h("div", { className: "qi-home-note" }, [
        icon("warning"),
        h("span", {
          text: "生成图片的下载入口从完成时开始计算，仅保留 24 小时；预览记录仍可继续查看。",
        }),
      ]),
    ].filter(Boolean);
  }

  function formatHistoryTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "时间未知";
    return new Intl.DateTimeFormat("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date);
  }

  function historyModeLabel(result) {
    return result?.mode === "image-edit" ? "图像编辑" : "文生图";
  }

  function openHistoryResult(result) {
    historyViewResult = result;
    resultDetailBackStage = "history";
    state.stage = "result";
    renderPanel();
    void hydrateSavedImages(result);
  }

  function renderPreservedUrlsSection() {
    if (!preservedUrlEntries.length && !preservedUrlError) return null;
    const list = h("div", { className: "qi-preserved-url-list" });
    for (const entry of preservedUrlEntries) {
      const active = isPreservedUrlAvailable(entry);
      for (const image of entry.images || []) {
        const url = validDownloadUrl(image?.sourceUrl);
        if (!url) continue;
        const available = active && Boolean(url);
        const copyButton = available
          ? button(
              "复制",
              "qi-url-copy",
              () => void copyTextWithFeedback(url, "已复制保留的下载 URL"),
              { icon: "copy", title: "复制保留的下载 URL" },
            )
          : null;
        list.append(
          h("div", { className: "qi-preserved-url-row" }, [
            h("div", { className: "qi-preserved-url-head" }, [
              h("span", {
                text: `任务 ${entry.jobId} · 生成于 ${formatHistoryTime(entry.createdAt)}`,
              }),
              h("span", {
                className: active ? "qi-history-expiry" : "qi-history-expiry is-expired",
                text: preservedUrlRemainingLabel(entry),
              }),
            ]),
            h("div", { className: "qi-download-url is-compact" }, [
              h("span", {
                className: "qi-download-url-label",
                text: `图 ${Number(image.index) + 1 || 1} URL`,
              }),
              available
                ? h("a", {
                    className: "qi-download-url-link",
                    text: url,
                    title: url,
                    attrs: {
                      href: url,
                      target: "_blank",
                      rel: "noopener noreferrer",
                    },
                  })
                : h("span", {
                    className: "qi-download-url-expired",
                    text: "下载 URL 已超过 24 小时有效期",
                  }),
              copyButton,
            ]),
          ]),
        );
      }
    }
    return h("section", { className: "qi-preserved-urls" }, [
      h("h3", { text: "已删除记录保留的 URL" }),
      h("p", {
        text: preservedUrlEntries.length
          ? "原记录与本地图片已删除；这里只保留删除时仍处于 24 小时有效期内的临时下载 URL。"
          : "读取已保留 URL 失败；本地已删除的生成记录不会因此恢复。",
      }),
      preservedUrlError
        ? h("div", { className: "qi-info-banner" }, [
            icon("warning"),
            h("span", { text: preservedUrlError }),
          ])
        : null,
      list.children.length ? list : null,
    ]);
  }

  function renderHistoryBody() {
    if (historyLoading && !historyEntries.length) {
      return [
        h("h2", { className: "qi-section-title", text: "生成记录" }),
        h("div", { className: "qi-history-state" }, [
          h("div", { className: "qi-progress-ring" }),
          h("span", { text: "正在读取生成记录…" }),
        ]),
      ];
    }
    if (historyError && !historyEntries.length) {
      return [
        h("h2", { className: "qi-section-title", text: "生成记录" }),
        h("div", { className: "qi-info-banner" }, [icon("warning"), h("span", { text: historyError })]),
      ];
    }
    if (!historyEntries.length) {
      return [
        h("h2", { className: "qi-section-title", text: "生成记录" }),
        h("div", { className: "qi-history-empty" }, [
          icon("image"),
          h("strong", { text: "还没有生成记录" }),
          h("span", { text: "完成一次 Qwen Image 生成后，结果会出现在这里。" }),
        ]),
        renderPreservedUrlsSection(),
      ].filter(Boolean);
    }

    const list = h("div", { className: "qi-history-list" });
    for (const entry of historyEntries) {
      const model = MODELS.find((item) => item.id === entry.modelId);
      const image = entry.images?.[0];
      const previewSource = image?.localDataUrl || image?.sourceUrl || "";
      const available = isDownloadAvailable(entry);
      const selected = historyManaging && historySelectedIds.has(entry.jobId);
      const preview = h("button", {
        type: "button",
        className: "qi-history-preview",
        ariaLabel: historyManaging ? "选择生成记录" : "查看生成记录",
      }, [
        previewSource
          ? h("img", { attrs: { src: previewSource, alt: "生成记录预览", loading: "lazy" } })
          : h("span", { className: "qi-history-preview-placeholder" }, icon("image")),
        h("span", { className: "qi-history-count", text: `${entry.images?.length || 0} 张` }),
      ]);
      preview.addEventListener("click", () => {
        if (historyManaging) toggleHistorySelection(entry.jobId);
        else openImageViewer(entry, 0, previewSource);
      });

      const download = h("button", {
        type: "button",
        className: `qi-button${available ? " is-primary" : ""}`,
        disabled: !available,
      }, [
        icon("download"),
        h("span", {
          text: available
            ? (entry.images?.length || 0) > 1
              ? "下载全部"
              : "下载图片"
            : "下载已过期",
        }),
      ]);
      download.addEventListener("click", () => void downloadResultImages(entry));

      const view = button("查看", "qi-button", () => openHistoryResult(entry), { icon: "image" });
      const openFolder = button(
        "打开文件夹",
        "qi-button",
        () => void openResultFolder(entry),
        { icon: "folder", title: "在文件资源管理器中定位该次生成的结果图片" },
      );
      const selection = h("label", { className: "qi-history-select" }, [
        h("input", {
          type: "checkbox",
          ariaLabel: selected ? "取消选择这条生成记录" : "选择这条生成记录",
        }),
        h("span", { text: selected ? "已选择" : "选择记录" }),
      ]);
      const checkbox = selection.querySelector("input");
      if (checkbox) {
        checkbox.checked = selected;
        checkbox.addEventListener("change", () => toggleHistorySelection(entry.jobId));
      }
      const info = h("div", { className: "qi-history-info" }, [
        historyManaging ? selection : null,
        h("div", { className: "qi-history-model-row" }, [
          h("strong", { text: model?.name || entry.modelId }),
          h("span", { className: "qi-badge", text: historyModeLabel(entry) }),
        ]),
        h("div", { className: "qi-history-prompt", text: entry.prompt || "未保存提示词" }),
        h("div", { className: "qi-history-meta", text: `${formatHistoryTime(entry.createdAt)} · ${entry.images?.length || 0} 张图片` }),
        h("div", {
          className: `qi-history-expiry${available ? "" : " is-expired"}`,
          text: downloadRemainingLabel(entry),
        }),
        createDownloadUrlElement(entry, 0, { compact: true }),
        historyManaging
          ? h("div", {
              className: "qi-help",
              text: "点击卡片、预览图或复选框切换选择；管理模式下不显示单条操作。",
            })
          : h("div", { className: "qi-history-actions" }, [view, openFolder, download]),
      ]);
      const card = h(
        "article",
        {
          className: `qi-history-card${historyManaging ? " is-managing" : ""}${selected ? " is-selected" : ""}`,
          attrs: { "data-qi-history-id": entry.jobId },
        },
        [preview, info],
      );
      if (historyManaging) {
        card.addEventListener("click", (event) => {
          if (event.target.closest?.("button, a, input, label")) return;
          toggleHistorySelection(entry.jobId);
        });
      }
      list.append(card);
    }
    const remaining = Math.max(0, historyTotal - historyEntries.length);
    const allSelected =
      historyEntries.length > 0 &&
      historyEntries.every((entry) => entry?.jobId && historySelectedIds.has(entry.jobId));
    const pagination = historyManaging
      ? h("div", { className: "qi-history-pagination" }, [
          h("span", { text: "管理模式已载入全部记录；可全选后一次删除。" }),
          h("span", {
            className: "qi-history-pagination-done",
            text: `已选择 ${historySelectedIds.size} / ${historyEntries.length} 条`,
          }),
        ])
      : h("div", { className: "qi-history-pagination" }, [
          h("span", {
            text: `已显示 ${historyEntries.length} / ${historyTotal} 条`,
          }),
          remaining > 0 || historyHasMore
            ? button(
                historyLoadingMore ? "正在加载…" : `加载更多（剩余 ${remaining} 条）`,
                "qi-button",
                () => void loadMoreHistory(),
                {
                  icon: historyLoadingMore ? null : "chevron",
                  disabled: historyLoading || historyLoadingMore,
                },
              )
            : h("span", { className: "qi-history-pagination-done", text: "已加载全部记录" }),
        ]);
    const headingActions = h("div", { className: "qi-history-heading-actions" }, [
      historyManaging
        ? button(allSelected ? "取消全选" : "全选", "qi-button", toggleSelectAllHistory, {
            icon: "check",
            disabled: !historyEntries.length,
          })
        : button("管理记录", "qi-button", () => void enterHistoryManagement(), {
            icon: "trash",
            title: "选择并批量删除生成记录",
          }),
      historyManaging
        ? button(
            `删除所选${historySelectedIds.size ? `（${historySelectedIds.size}）` : ""}`,
            "qi-button is-danger",
            () => void deleteSelectedHistory(),
            { icon: "trash", disabled: !historySelectedIds.size },
          )
        : null,
      historyManaging
        ? button("退出管理", "qi-button", exitHistoryManagement)
        : null,
      button(
        "刷新",
        "qi-button",
        () => {
          void Promise.all([
            refreshHistory({ reset: !historyManaging, all: historyManaging }),
            loadPreservedUrls(),
          ])
            .then(() => hydrateHistoryPreviews())
            .then(() => {
              if (state.panelOpen && state.stage === "history") renderPanel();
            });
        },
        { icon: "retry", disabled: historyLoading || historyLoadingMore },
      ),
    ]);
    return [
      h("div", { className: "qi-history-heading" }, [
        h("div", {}, [
          h("h2", { className: "qi-section-title", text: "生成记录" }),
          h("p", {
            className: "qi-section-desc",
            text: historyManaging
              ? `共 ${historyTotal} 条；删除记录会同时清理任务文件夹中的本地结果，仍有效的 URL 会单独保留。`
              : `共 ${historyTotal} 条；每次加载 ${HISTORY_PAGE_SIZE} 条，图片下载入口从生成完成起 24 小时内有效。`,
          }),
        ]),
        headingActions,
      ]),
      list,
      pagination,
      renderPreservedUrlsSection(),
    ].filter(Boolean);
  }

  function renderSteps() {
    const names = ["模型", "功能", "参数"];
    return h(
      "div",
      { className: "qi-steps" },
      names.flatMap((name, index) => {
        const classes = ["qi-step"];
        if (index === state.step) classes.push("is-active");
        if (index < state.step) classes.push("is-done");
        const stepButton = h(
          "button",
          { type: "button", className: classes.join(" ") },
          [
            h("span", { className: "qi-step-number" }, index < state.step ? icon("check") : String(index + 1)),
            h("span", { text: name }),
          ],
        );
        stepButton.addEventListener("click", () => {
          state.step = index;
          renderPanel();
        });
        return index < names.length - 1
          ? [stepButton, h("div", { className: "qi-step-line" })]
          : [stepButton];
      }),
    );
  }

  function renderModelStep() {
    const groups = ["3.5", "3.0", "2.1", "2.0"];
    const content = h("div", { className: "qi-model-groups" });
    for (const family of groups) {
      const models = MODELS.filter((model) => model.family === family);
      const grid = h("div", { className: "qi-model-grid" });
      for (const model of models) {
        const choice = h(
          "button",
          {
            type: "button",
            className: `qi-card-choice${state.modelId === model.id ? " is-selected" : ""}`,
          },
          [
            h("div", { className: "qi-choice-head" }, [
              model.name,
              model.badge ? h("span", { className: "qi-badge", text: model.badge }) : null,
            ]),
            h("div", { className: "qi-choice-desc", text: model.description }),
            h("div", {
              className: "qi-choice-meta",
              text: `参考图上限 ${model.maxImages} 张 · ${model.negativePrompt ? "支持反向提示词" : "不支持反向提示词"}${
                model.forceRgba ? " · 透明 PNG / 持续编辑" : ""
              }`,
            }),
          ],
        );
        choice.addEventListener("click", () => {
          state.modelId = model.id;
          state.promptExtendMode = model.defaultPromptExtendMode || "direct";
          normalizeState();
          persistDraft();
          renderPanel();
        });
        grid.append(choice);
      }
      content.append(
        h("section", {}, [
          h("div", { className: "qi-model-group-title" }, `Qwen-Image ${family}`),
          grid,
        ]),
      );
    }
    return [
      h("h2", { className: "qi-section-title", text: "选择模型版本" }),
      h("p", {
        className: "qi-section-desc",
        text: "参数会根据所选模型自动匹配；使用日期快照模型时，可在自定义 Endpoint 或后续版本中扩展。",
      }),
      content,
    ];
  }

  function renderFunctionStep() {
    const model = currentModel();
    const options = [
      {
        id: "text-to-image",
        icon: "text",
        name: "文生图",
        desc: "只向模型提供提示词，直接生成新图像。",
        meta: "不消耗参考图额度",
      },
      {
        id: "image-edit",
        icon: "image",
        name: "图像编辑 / 图生图",
        desc: "添加 1 张或多张参考图，根据提示词编辑、融合或重绘。",
        meta: `${model.name} 最多支持 ${model.maxImages} 张参考图`,
      },
    ];
    return [
      h("h2", { className: "qi-section-title", text: "选择生成功能" }),
      h("p", {
        className: "qi-section-desc",
        text: "图生图和图像编辑使用同一个 DashScope 同步接口；是否传入参考图决定调用模式。",
      }),
      h(
        "div",
        { className: "qi-model-grid" },
        options.map((option) => {
          const card = h(
            "button",
            {
              type: "button",
              className: `qi-card-choice${state.mode === option.id ? " is-selected" : ""}`,
            },
            [
              h("div", { className: "qi-choice-head" }, [icon(option.icon), option.name]),
              h("div", { className: "qi-choice-desc", text: option.desc }),
              h("div", { className: "qi-choice-meta", text: option.meta }),
            ],
          );
          card.addEventListener("click", () => {
            state.mode = option.id;
            normalizeState();
            persistDraft();
            renderPanel();
          });
          return card;
        }),
      ),
    ];
  }

  function makeToggle(title, description, selected, onToggle) {
    const control = h("button", {
      type: "button",
      className: `qi-switch${selected ? " is-on" : ""}`,
      ariaLabel: `${title}${selected ? "已开启" : "已关闭"}`,
    });
    control.addEventListener("click", onToggle);
    return h("div", { className: "qi-toggle-row" }, [
      h("div", { className: "qi-toggle-copy" }, [
        h("div", { className: "qi-toggle-title", text: title }),
        h("div", { className: "qi-toggle-desc", text: description }),
      ]),
      control,
    ]);
  }

  function renderParameterStep() {
    const model = currentModel();
    const sizeSelect = h(
      "select",
      { className: "qi-select", ariaLabel: "输出尺寸" },
      PAGE_SIZE_PRESETS.map((preset) =>
        h("option", { text: preset.label, attrs: { value: preset.value, selected: preset.value === state.sizePreset } }),
      ),
    );
    sizeSelect.addEventListener("change", () => {
      state.sizePreset = sizeSelect.value;
      persistDraft();
      renderPanel();
    });

    const customWidth = h("input", {
      className: "qi-input",
      type: "number",
      attrs: { min: "256", max: "4096", step: "16", value: state.customWidth },
      ariaLabel: "自定义宽度",
    });
    const customHeight = h("input", {
      className: "qi-input",
      type: "number",
      attrs: { min: "256", max: "4096", step: "16", value: state.customHeight },
      ariaLabel: "自定义高度",
    });
    customWidth.addEventListener("input", () => {
      state.customWidth = Number.parseInt(customWidth.value, 10) || 1024;
      persistDraft();
    });
    customHeight.addEventListener("input", () => {
      state.customHeight = Number.parseInt(customHeight.value, 10) || 1024;
      persistDraft();
    });

    const count = h(
      "div",
      { className: "qi-segment", attrs: { role: "group", "aria-label": "生成数量" } },
      [1, 2, 3, 4, 5, 6].map((value) => {
        const item = h("button", {
          type: "button",
          className: state.n === value ? "is-selected" : "",
          text: `${value} 张`,
        });
        item.addEventListener("click", () => {
          state.n = value;
          persistDraft();
          renderPanel();
        });
        return item;
      }),
    );

    const seedInput = h("input", {
      className: "qi-input",
      type: "text",
      attrs: { inputmode: "numeric", placeholder: "留空则随机", value: state.seed },
      ariaLabel: "随机种子",
    });
    seedInput.addEventListener("input", () => {
      state.seed = seedInput.value.replace(/[^\d]/g, "").slice(0, 10);
      persistDraft();
    });

    const negativeInput = h("textarea", {
      className: "qi-textarea",
      attrs: {
        placeholder: "描述不希望出现在画面中的内容，最多 500 字",
        maxlength: "500",
      },
      ariaLabel: "反向提示词",
      text: state.negativePrompt,
    });
    negativeInput.addEventListener("input", () => {
      state.negativePrompt = negativeInput.value.slice(0, 500);
      persistDraft();
    });

    const blocks = [
      h("div", { className: "qi-form-grid" }, [
        h("label", { className: "qi-field" }, [
          h("span", { className: "qi-label", text: "输出尺寸" }),
          sizeSelect,
          h("span", { className: "qi-help", text: "总像素与宽高比由 DashScope 官方限制校验。" }),
        ]),
        h("div", { className: "qi-field" }, [
          h("span", { className: "qi-label", text: "输出数量" }),
          count,
          h("span", { className: "qi-help", text: "按成功生成张数计费，1–6 张。" }),
        ]),
        state.sizePreset === "custom"
          ? h("div", { className: "qi-field is-wide" }, [
              h("span", { className: "qi-label", text: "自定义尺寸（像素）" }),
              h("div", { className: "qi-form-grid" }, [
                h("label", { className: "qi-field" }, [h("span", { className: "qi-help", text: "宽度" }), customWidth]),
                h("label", { className: "qi-field" }, [h("span", { className: "qi-help", text: "高度" }), customHeight]),
              ]),
            ])
          : null,
      ]),
      makeToggle(
        "提示词智能改写",
        "开启后会由模型扩写、润色简短提示词，通常增加 3–5 秒耗时。",
        state.promptExtend,
        () => {
          state.promptExtend = !state.promptExtend;
          persistDraft();
          renderPanel();
        },
      ),
    ];

    if (model.promptExtendMode && state.promptExtend) {
      const modeControl = h("div", { className: "qi-segment" }, [
        (() => {
          const direct = h("button", {
            type: "button",
            className: state.promptExtendMode === "direct" ? "is-selected" : "",
            text: "Direct · 通用增强",
          });
          direct.addEventListener("click", () => {
            state.promptExtendMode = "direct";
            persistDraft();
            renderPanel();
          });
          return direct;
        })(),
        (() => {
          const agent = h("button", {
            type: "button",
            className: state.promptExtendMode === "agent" ? "is-selected" : "",
            text: model.agentInEdit ? "Agent · 智能体增强" : "Agent · 仅文生图",
            disabled: state.mode !== "text-to-image" && !model.agentInEdit,
            title:
              state.mode !== "text-to-image" && !model.agentInEdit
                ? "当前模型的图像编辑模式不支持 Agent 改写"
                : "使用智能体提示词增强",
          });
          agent.addEventListener("click", () => {
            state.promptExtendMode = "agent";
            persistDraft();
            renderPanel();
          });
          return agent;
        })(),
      ]);
      blocks.push(
        h("div", { className: "qi-field" }, [
          h("span", { className: "qi-label", text: "提示词改写方式" }),
          modeControl,
          h("span", {
            className: "qi-help",
            text: model.agentInEdit
              ? "Agent 同时支持文生图和图像编辑；复杂指令可优先使用，严格遵循时也可改用 Direct。"
              : "旧版模型的 Agent 仅支持文生图；图像编辑会自动使用 Direct。",
          }),
        ]),
      );
    }

    if (model.thinking && state.promptExtend) {
      blocks.push(
        makeToggle(
          "思考模式",
          "增强推理与画面规划能力，但会增加生成耗时；仅在开启提示词改写时生效。",
          state.enableThinking,
          () => {
            state.enableThinking = !state.enableThinking;
            persistDraft();
            renderPanel();
          },
        ),
      );
    }

    if (model.forceRgba) {
      blocks.push(
        makeToggle(
          "透明背景 PNG（RGBA）",
          "强制模型返回带 Alpha 通道的 PNG；请在提示词中说明哪些区域应透明。此选项与持续编辑互斥。",
          state.forceRgba,
          () => {
            state.forceRgba = !state.forceRgba;
            if (state.forceRgba) state.consistentEdit = false;
            persistDraft();
            renderPanel();
          },
        ),
      );
    }

    if (model.consistentEdit && state.mode === "image-edit") {
      blocks.push(
        makeToggle(
          "持续编辑",
          "尽量保留未指定修改的区域；至少需要一张不含透明通道的 RGB 参考图，且不能与透明背景 PNG 同时开启。",
          state.consistentEdit,
          () => {
            state.consistentEdit = !state.consistentEdit;
            if (state.consistentEdit) state.forceRgba = false;
            persistDraft();
            renderPanel();
          },
        ),
      );
    }

    if (model.negativePrompt) {
      blocks.push(
        h("label", { className: "qi-field" }, [
          h("span", { className: "qi-label", text: "反向提示词（可选）" }),
          negativeInput,
          h("span", { className: "qi-help", text: "仅 Qwen-Image 2.0 / 3.0 支持；2.1 / 3.5 请把限制写入正向提示词。" }),
        ]),
      );
    }

    blocks.push(
      h("div", { className: "qi-form-grid" }, [
        h("label", { className: "qi-field" }, [
          h("span", { className: "qi-label", text: "随机种子（可选）" }),
          seedInput,
          h("span", { className: "qi-help", text: "固定种子可提高结果稳定性，但不保证完全一致。" }),
        ]),
        h("div", { className: "qi-field" }, [
          h("span", { className: "qi-label", text: "水印" }),
          makeToggle("添加 AI 生成水印", "在图片右下角添加模型水印。", state.watermark, () => {
            state.watermark = !state.watermark;
            persistDraft();
            renderPanel();
          }),
        ]),
      ]),
    );

    return [
      h("h2", { className: "qi-section-title", text: "设置生成参数" }),
      h("p", {
        className: "qi-section-desc",
        text: `当前模型：${model.id}。不兼容的参数不会发送到 DashScope。`,
      }),
      h("div", { className: "qi-form-grid" }, [
        h("div", { className: "qi-field is-wide" }, blocks),
      ]),
    ];
  }

  function summaryRow(label, value, editStep, extra) {
    const edit = h("button", { type: "button", className: "qi-edit-btn" }, [icon("edit"), "修改"]);
    edit.addEventListener("click", () => {
      state.stage = "select";
      state.step = editStep;
      renderPanel();
    });
    return h("div", { className: "qi-summary-row" }, [
      h("div", { className: "qi-summary-label", text: label }),
      h("div", { className: "qi-summary-value" }, [
        value,
        extra ? h("small", { text: extra }) : null,
      ]),
      edit,
    ]);
  }

  function referenceTile(reference, index) {
    const actions = h("div", { className: "qi-ref-actions" });
    if (index > 0) {
      const left = buttonIcon("back", "前移", "", () => moveReference(index, -1));
      left.className = "";
      actions.append(left);
    }
    if (index < state.references.length - 1) {
      const right = buttonIcon("chevron", "后移", "", () => moveReference(index, 1));
      actions.append(right);
    }
    const remove = buttonIcon("close", "移除参考图", "", () => {
      const [removed] = state.references.splice(index, 1);
      if (String(removed?.previewUrl || "").startsWith("blob:")) {
        URL.revokeObjectURL(removed.previewUrl);
      }
      persistDraft();
      renderPanel();
    });
    actions.append(remove);
    const previewSource = reference.previewUrl || reference.dataUrl || "";
    return h("div", { className: "qi-ref-tile", title: reference.name }, [
      previewSource
        ? h("img", { attrs: { src: previewSource, alt: reference.name } })
        : h("div", { className: "qi-ref-fallback" }, [icon("image")]),
      h("span", { className: "qi-ref-index", text: `图${index + 1}` }),
      actions,
    ]);
  }

  function moveReference(index, delta) {
    const next = index + delta;
    if (next < 0 || next >= state.references.length) return;
    [state.references[index], state.references[next]] = [state.references[next], state.references[index]];
    persistDraft();
    renderPanel();
  }

  function fileToReference(file) {
    return new Promise((resolve, reject) => {
      const extension = (file.name.match(/\.[^.]+$/) || [""])[0].toLowerCase();
      const extensionMimes = {
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".bmp": "image/bmp",
        ".tif": "image/tiff",
        ".tiff": "image/tiff",
        ".webp": "image/webp",
        ".gif": "image/gif",
      };
      const mime = IMAGE_TYPES.has(file.type) ? file.type : extensionMimes[extension] || "";
      if (!mime) {
        reject(new Error("参考图格式需为 JPG、PNG、BMP、TIFF、WEBP 或 GIF"));
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        reject(new Error("单张参考图不能超过 10 MB"));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("读取参考图失败"));
      reader.onload = () => {
        const raw = String(reader.result);
        const comma = raw.indexOf(",");
        const base64 = comma >= 0 ? raw.slice(comma + 1) : raw;
        const dataUrl = `data:${mime};base64,${base64}`;
        const previewUrl = URL.createObjectURL(file);
        ctx.backend
          .call(
            "stageLocalReference",
            {
              name: file.name,
              size: file.size,
              type: mime,
              dataUrl,
            },
            { timeout: 24000 },
          )
          .then((staged) => {
            resolve({
              referenceId: staged.referenceId,
              kind: staged.kind,
              name: staged.name || file.name,
              size: staged.size || file.size,
              bytes: staged.bytes || file.size,
              type: staged.type || mime,
              mime: staged.mime || mime,
              previewUrl,
            });
          })
          .catch((error) => {
            URL.revokeObjectURL(previewUrl);
            reject(error);
          });
      };
      reader.readAsDataURL(file);
    });
  }

  async function addFiles(fileList) {
    if (state.mode !== "image-edit") {
      ctx.toast("请先在“功能”步骤选择图像编辑后再添加参考图", { type: "info" });
      return;
    }
    const model = currentModel();
    const files = [...fileList].filter(Boolean);
    const remaining = model.maxImages - state.references.length;
    if (remaining <= 0) {
      ctx.toast(`${model.name} 最多支持 ${model.maxImages} 张参考图`, { type: "warn" });
      return;
    }
    const accepted = [];
    for (const file of files.slice(0, remaining)) {
      try {
        accepted.push(await fileToReference(file));
      } catch (error) {
        ctx.toast(error.message || "添加参考图失败", { type: "error" });
      }
    }
    if (files.length > remaining) {
      ctx.toast(`已添加 ${remaining} 张，超过 ${model.name} 的参考图上限`, { type: "warn" });
    }
    if (accepted.length) {
      state.references.push(...accepted);
      detachedDraftNotice = false;
      persistDraft();
      renderPanel();
    }
  }

  function triggerFilePicker() {
    const input = h("input", {
      type: "file",
      attrs: {
        accept: ".jpg,.jpeg,.png,.bmp,.tif,.tiff,.webp,.gif,image/jpeg,image/png,image/bmp,image/tiff,image/webp,image/gif",
        multiple: "multiple",
      },
      style: { display: "none" },
    });
    input.addEventListener("change", () => {
      void addFiles(input.files);
      input.remove();
    });
    panel.append(input);
    input.click();
  }

  function previewEffectiveParameters() {
    const model = currentModel();
    const parameters = {
      n: Math.max(1, Math.min(6, Number.parseInt(state.n, 10) || 1)),
      prompt_extend: state.promptExtend !== false,
      watermark: state.watermark === true,
    };
    const size = sizeValue();
    if (size && size !== "auto") parameters.size = size;
    if (model.negativePrompt && String(state.negativePrompt || "").trim()) {
      parameters.negative_prompt = String(state.negativePrompt).trim();
    }
    if (model.promptExtendMode) {
      const requestedMode =
        state.promptExtendMode ?? model.defaultPromptExtendMode ?? "direct";
      parameters.prompt_extend_mode = requestedMode === "agent" ? "agent" : "direct";
    }
    if (model.forceRgba && state.forceRgba === true) parameters.force_rgba = true;
    if (
      model.consistentEdit &&
      state.mode === "image-edit" &&
      state.consistentEdit === true
    ) {
      parameters.consistent_edit = true;
    }
    if (model.thinking && parameters.prompt_extend) {
      parameters.enable_thinking = state.enableThinking === true;
    }
    if (String(state.seed || "").trim()) parameters.seed = Number(state.seed);
    return parameters;
  }

  function estimateTransportPlan() {
    const thresholdBytes = Number(connection.thresholdBytes) || 15 * 1024 * 1024;
    const references = state.mode === "image-edit" ? state.references : [];
    const body = {
      model: state.modelId,
      input: {
        messages: [
          {
            role: "user",
            content: [
              ...references.map(() => ({ image: "" })),
              { text: String(state.prompt || "").trim() },
            ],
          },
        ],
      },
      parameters: previewEffectiveParameters(),
    };
    let inlineBodyBytes = new TextEncoder().encode(JSON.stringify(body)).length;
    for (const reference of references) {
      if (reference.referenceId || reference.kind === "localFile" || reference.kind === "staged") {
        const prefix = `data:${reference.type || reference.mime || "image/png"};base64,`;
        inlineBodyBytes +=
          new TextEncoder().encode(prefix).length +
          4 * Math.ceil(Number(reference.size || reference.bytes || 0) / 3);
      } else {
        inlineBodyBytes +=
          new TextEncoder().encode(JSON.stringify(String(reference.dataUrl || ""))).length - 2;
      }
    }
    const useTemporaryFiles =
      state.mode === "image-edit" &&
      inlineBodyBytes > thresholdBytes &&
      references.length > 0;
    return {
      transport: useTemporaryFiles ? "temporary-file-service" : "inline",
      inlineBodyBytes,
      thresholdBytes,
      uploadCount: useTemporaryFiles ? references.length : 0,
    };
  }

  function formatTransportBytes(bytes) {
    return `${(Number(bytes || 0) / 1048576).toFixed(2)} MiB`;
  }

  function renderSummaryBody() {
    const model = currentModel();
    const transportPlan = estimateTransportPlan();
    const summary = h("div", { className: "qi-summary" }, [
      summaryRow("模型", model.name, 0, model.id),
      summaryRow("功能", modeLabel(), 1, state.mode === "image-edit" ? `最多 ${model.maxImages} 张参考图` : "不传参考图"),
      summaryRow("尺寸", sizeLabel(), 2, state.sizePreset === "auto" ? "由模型自动推荐" : sizeValue().replace("*", " × ")),
      summaryRow("数量", `${state.n} 张`, 2, state.n > 1 ? `将产生 ${state.n} 张计费` : "单张计费"),
      summaryRow("提示词改写", state.promptExtend ? "开启" : "关闭", 2, state.promptExtend ? `方式：${state.promptExtendMode === "agent" ? "Agent" : "Direct"}` : "完整保留原始提示词"),
    ]);
    if (model.thinking) {
      summary.append(
        summaryRow(
          "思考模式",
          state.enableThinking ? "开启" : "关闭",
          2,
          state.promptExtend ? "增强推理会增加耗时" : "未开启改写时不生效",
        ),
      );
    }
    if (model.forceRgba) {
      summary.append(
        summaryRow(
          "透明背景 PNG",
          state.forceRgba ? "开启" : "关闭",
          2,
          state.forceRgba ? "强制返回 RGBA PNG" : "使用模型常规输出格式",
        ),
      );
    }
    if (model.consistentEdit && state.mode === "image-edit") {
      summary.append(
        summaryRow(
          "持续编辑",
          state.consistentEdit ? "开启" : "关闭",
          2,
          state.consistentEdit ? "尽量保留未修改区域" : "使用标准编辑方式",
        ),
      );
    }
    if (model.negativePrompt) {
      summary.append(
        summaryRow(
          "反向提示词",
          state.negativePrompt ? `${state.negativePrompt.slice(0, 34)}${state.negativePrompt.length > 34 ? "…" : ""}` : "未填写",
          2,
        ),
      );
    }
    summary.append(
      summaryRow("随机种子", state.seed || "随机", 2),
      summaryRow("水印", state.watermark ? "添加" : "不添加", 2),
    );

    if (state.mode === "image-edit") {
      const zone = h("div", { className: "qi-ref-zone" });
      state.references.forEach((reference, index) => zone.append(referenceTile(reference, index)));
      if (state.references.length < model.maxImages) {
        const add = h("button", { type: "button", className: "qi-add-tile", title: "添加参考图" }, [
          icon("plus"),
          h("span", { text: "参考图" }),
        ]);
        add.addEventListener("click", triggerFilePicker);
        zone.append(add);
      }
      if (!state.references.length) {
        zone.append(h("span", { className: "qi-ref-empty-note", text: `添加 1–${model.maxImages} 张图片；顺序对应提示词中的图1、图2…` }));
      }
      summary.append(
        h("div", { className: "qi-summary-row qi-ref-row" }, [
          h("div", { className: "qi-summary-label" }, `参考图 ${state.references.length}/${model.maxImages}`),
          zone,
        ]),
      );
    }
    summary.append(
      summaryRow(
        "参考图提交方式",
        transportPlan.transport === "temporary-file-service"
          ? `超过 ${formatTransportBytes(transportPlan.thresholdBytes)}：自动使用百炼临时文件（${transportPlan.uploadCount} 张）`
          : `不超过 ${formatTransportBytes(transportPlan.thresholdBytes)}：直接内联`,
        2,
        transportPlan.transport === "temporary-file-service"
          ? "仅在确认生成后上传，模型绑定 48 小时"
          : "延迟更低，不调用临时文件服务",
      ),
      summaryRow(
        "预计请求体",
        formatTransportBytes(transportPlan.inlineBodyBytes),
        2,
        `当前 Endpoint：${connection.endpointClass === "workspace" ? "业务空间专属域名" : connection.endpointClass === "custom" ? "自定义地址（保守阈值）" : "普通 DashScope 域名"}`,
      ),
    );

    const prompt = h("textarea", {
      className: "qi-textarea",
      attrs: {
        "data-qi-prompt": "true",
        placeholder:
          state.mode === "image-edit"
            ? "输入编辑指令，例如：把图1中的文字改为…；将图2的主体融入图1的场景…"
            : "详细描述主体、场景、构图、风格、光线和画面文字…",
      },
      ariaLabel: "提示词",
    });
    prompt.value = state.prompt || "";
    prompt.addEventListener("input", () => {
      state.prompt = prompt.value;
      persistDraft();
      updateGenerateButton();
    });

    const promptBox = h("div", { className: "qi-prompt-box" }, [
      h("div", { className: "qi-prompt-head" }, [
        h("strong", { text: state.mode === "image-edit" ? "编辑指令" : "文生图提示词" }),
        h("span", { text: "支持中英文；建议直接描述画面或引用图1、图2…" }),
        h("div", { className: "qi-spacer" }),
        h("span", { text: `${state.prompt.length} 字符` }),
      ]),
      prompt,
    ]);

    const children = [];
    if (detachedDraftNotice) {
      children.push(
        h("div", { className: "qi-info-banner" }, [
          icon("warning"),
          h("span", {
            text: "为避免长期保存大体积文件，上次草稿中的参考图已从本地存储清除；请重新添加。模型、参数和提示词草稿仍已保留。",
          }),
        ]),
      );
    }
    if (!connection.configured && connection.endpointMode !== "loading") {
      children.push(
        h("div", { className: "qi-info-banner" }, [
          icon("lock"),
          h("span", {
            text: "尚未配置百炼 API Key。请在 Codex++ 管理器中打开本拓展的“设置”，填写 API Key、地域和可选业务空间 ID；不要将 Key 发到对话中。",
          }),
        ]),
      );
    } else if (connection.endpointValid === false) {
      children.push(
        h("div", { className: "qi-info-banner" }, [
          icon("warning"),
          h("span", {
            text: `Endpoint 配置无效：${connection.endpointError || "请检查地域、业务空间 ID 或专属 Base URL"}`,
          }),
        ]),
      );
    }
    children.push(summary, promptBox);
    return children;
  }

  function resultImages(result, useSaved = false) {
    const images = [];
    for (const image of result?.images || []) {
      images.push({
        src: image.localDataUrl || image.sourceUrl || "",
        meta: image,
      });
    }
    if (useSaved && result?.images?.length) {
      void hydrateSavedImages(result);
    }
    return images;
  }

  async function hydrateSavedImages(result) {
    if (!result || result.__hydrating) return;
    result.__hydrating = true;
    await Promise.all(
      (result.images || []).map(async (image, index) => {
        if (image.localDataUrl) return;
        try {
          const data = await ctx.backend.call("getPreview", { jobId: result.jobId, index });
          image.localDataUrl = data.dataUrl;
          image.fileName = data.fileName;
        } catch {
          // Keep the temporary source URL if the local copy cannot be read.
        }
      }),
    );
    result.__hydrating = false;
    if (state.panelOpen) renderPanel();
    paintResultSlot();
  }

  async function downloadResultImage(result, index) {
    if (!isDownloadAvailable(result)) {
      ctx.toast("图片下载链接已超过 24 小时有效期", { type: "warn" });
      return;
    }
    try {
      let data = await ctx.backend.call("saveDownload", {
        jobId: result.jobId,
        index,
        confirmed: false,
      });
      if (data?.requiresConfirmation) {
        const answer = await ctx.ask({
          title: "任务文件夹已有结果",
          message: `任务目录“${data.directory}”中已有 ${data.existingFiles?.length || 1} 个文件。是否继续下载“${data.fileName}”？确认后只写入或覆盖本次下载文件，其他结果保留。`,
          options: [
            { value: "confirm", label: "继续下载" },
            { value: "cancel", label: "取消" },
          ],
        });
        if (answer?.value !== "confirm") return;
        data = await ctx.backend.call("saveDownload", {
          jobId: result.jobId,
          index,
          confirmed: true,
        });
      }
      ctx.toast(`图片已保存：${data.path}`, { type: "success" });
    } catch (error) {
      ctx.toast(error?.message || "保存图片失败", { type: "error" });
    }
  }

  async function downloadResultImages(result) {
    if (!isDownloadAvailable(result)) {
      ctx.toast("图片下载链接已超过 24 小时有效期", { type: "warn" });
      return;
    }
    const images = result.images || [];
    try {
      let confirmed = false;
      let startIndex = 0;
      const saved = [];
      const firstPlan = await ctx.backend.call("saveDownload", {
        jobId: result.jobId,
        index: 0,
        confirmed: false,
      });
      if (firstPlan?.requiresConfirmation) {
        const answer = await ctx.ask({
          title: "任务文件夹已有结果",
          message: `任务目录“${firstPlan.directory}”中已有 ${firstPlan.existingFiles?.length || 1} 个文件。是否继续下载这 ${images.length} 张图片？确认后只写入或覆盖本次下载文件，其他结果保留。`,
          options: [
            { value: "confirm", label: "继续下载" },
            { value: "cancel", label: "取消" },
          ],
        });
        if (answer?.value !== "confirm") return;
        confirmed = true;
      } else {
        saved.push(firstPlan);
        startIndex = 1;
      }
      for (let index = startIndex; index < images.length; index += 1) {
        saved.push(
          await ctx.backend.call("saveDownload", {
            jobId: result.jobId,
            index,
            confirmed,
          }),
        );
      }
      const directory = saved[0]?.directory || "";
      ctx.toast(
        saved.length === 1
          ? `图片已保存：${saved[0].path}`
          : `已保存 ${saved.length} 张图片到：${directory}`,
        { type: "success" },
      );
    } catch (error) {
      ctx.toast(error?.message || "保存图片失败", { type: "error" });
    }
  }

  async function openResultFolder(result) {
    if (!result?.jobId) return;
    try {
      const opened = await ctx.backend.call("openResultFolder", {
        jobId: result.jobId,
      });
      ctx.toast(`已在文件资源管理器中打开：${opened.directory}`, { type: "success" });
    } catch (error) {
      ctx.toast(error?.message || "无法打开生成结果文件夹", { type: "error" });
    }
  }

  async function copyTextWithFeedback(text, successMessage) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const input = document.createElement("textarea");
        input.value = text;
        input.style.position = "fixed";
        input.style.left = "-9999px";
        document.body.append(input);
        input.select();
        const copied = document.execCommand("copy");
        input.remove();
        if (!copied) throw new Error("浏览器未允许复制");
      }
      ctx.toast(successMessage || "已复制下载 URL", { type: "success" });
    } catch (error) {
      ctx.toast(error?.message || "复制下载 URL 失败", { type: "error" });
    }
  }

  function createDownloadUrlElement(result, index = 0, options = {}) {
    const image = result?.images?.[index];
    const url = validDownloadUrl(image?.sourceUrl);
    const available = isDownloadAvailable(result) && Boolean(url);
    const compact = options.compact === true;
    const imageCount = result?.images?.length || 0;
    const label = compact
      ? imageCount > 1
        ? `下载 URL 1/${imageCount}`
        : "下载 URL"
      : `图 ${index + 1} 临时下载 URL`;
    const copyButton = available
      ? button("复制", "qi-url-copy", () => void copyTextWithFeedback(url), {
          icon: "copy",
          title: "复制下载 URL",
        })
      : null;
    return h("div", { className: `qi-download-url${compact ? " is-compact" : ""}` }, [
      h("span", { className: "qi-download-url-label", text: label }),
      available
        ? h("a", {
            className: "qi-download-url-link",
            text: url,
            title: url,
            attrs: {
              href: url,
              target: "_blank",
              rel: "noopener noreferrer",
            },
          })
        : h("span", {
            className: "qi-download-url-expired",
            text: url ? "下载 URL 已超过 24 小时有效期" : "未返回下载 URL",
          }),
      copyButton,
    ]);
  }

  function createResultPromptSection(result) {
    const prompt = String(result?.prompt || "").trim();
    const negativePrompt = String(result?.parameters?.negative_prompt || "").trim();
    const promptBlock = (label, text) =>
      h("section", { className: "qi-result-prompt" }, [
        h("div", { className: "qi-result-prompt-head" }, [
          h("strong", { text: label }),
          text
            ? button("复制", "qi-button qi-result-prompt-copy", () => {
                void copyTextWithFeedback(text, `已复制${label}`);
              }, { icon: "copy" })
            : null,
        ]),
        h("div", {
          className: "qi-result-prompt-text",
          text: text || "未保存提示词",
        }),
      ]);
    return h("div", { className: "qi-result-prompts" }, [
      promptBlock("提示词", prompt),
      negativePrompt ? promptBlock("反向提示词", negativePrompt) : null,
    ]);
  }

  function renderResultBody() {
    const result = historyViewResult || lastResult;
    if (!result) {
      return [h("div", { className: "qi-info-banner" }, [icon("image"), h("span", { text: "还没有生成结果。" })])];
    }
    const downloadAvailable = isDownloadAvailable(result);
    const grid = h("div", { className: "qi-results" });
    (result.images || []).forEach((image, index) => {
      const img = h("img", {
        attrs: {
          src: image.localDataUrl || image.sourceUrl || "",
          alt: `生成结果 ${index + 1}`,
          loading: "lazy",
        },
      });
      const imageButton = h("button", {
        type: "button",
        className: "qi-result-image-button",
        ariaLabel: `查看生成图片 ${index + 1}`,
      }, [img]);
      imageButton.addEventListener("click", () =>
        openImageViewer(result, index, image.localDataUrl || image.sourceUrl || img.src),
      );
      const download = buttonIcon("download", "下载", "qi-icon-btn", () => void downloadResultImage(result, index), {
        disabled: !downloadAvailable,
        title: downloadAvailable ? "下载图片" : "下载链接已过期",
      });
      grid.append(
        h("div", { className: "qi-result" }, [
          imageButton,
          h("div", { className: "qi-result-meta" }, [
            h("span", {
              text:
                image.width && image.height
                  ? `图${index + 1} · ${image.width} × ${image.height}`
                  : `图${index + 1} · ${image.mime || "image/png"}`,
            }),
            download,
          ]),
          createDownloadUrlElement(result, index),
        ]),
      );
    });
    const model = MODELS.find((item) => item.id === result.modelId);
    const resultFeatures = [];
    if (result.parameters?.force_rgba) resultFeatures.push("透明 PNG");
    if (result.parameters?.consistent_edit) resultFeatures.push("持续编辑");
    return [
      h("h2", { className: "qi-section-title", text: "生成完成" }),
      h("p", {
        className: "qi-section-desc",
        text: `已保存 ${result.images?.length || 0} 张图片。${downloadRemainingLabel(result)}；过期后仍可查看预览，但不能下载。`,
      }),
      grid,
      createResultPromptSection(result),
      h("div", { className: "qi-result-summary" }, [
        h("strong", { text: `${model?.name || result.modelId} · ${result.elapsedMs ? `${(result.elapsedMs / 1000).toFixed(1)} 秒` : "已完成"}` }),
        h("span", {
          text: `${historyModeLabel(result)} · ${result.images?.length || 0} 张图片${result.referenceCount ? ` · ${result.referenceCount} 张参考图` : ""}${
            resultFeatures.length ? ` · ${resultFeatures.join(" / ")}` : ""
          }`,
        }),
      ]),
    ];
  }

  function renderFooter() {
    if (state.stage === "home") {
      return h("div", { className: "qi-footer" }, [
        h("div", { className: "qi-spacer" }),
        button("关闭", "qi-button", closePanel),
      ]);
    }
    if (state.stage === "history") {
      return h("div", { className: "qi-footer" }, [
        button("返回首页", "qi-button", () => {
          state.stage = "home";
          historyViewResult = null;
          historyManaging = false;
          historySelectedIds.clear();
          deleteConfirmationJobIds = [];
          renderPanel();
        }, { icon: "back" }),
        h("div", { className: "qi-spacer" }),
        button("开始新生成", "qi-button is-primary", () => {
          state.stage = "select";
          state.step = 0;
          renderPanel();
        }, { icon: "spark" }),
      ]);
    }
    if (state.stage === "result") {
      const backToHistory = resultDetailBackStage === "history";
      const detailResult = historyViewResult || lastResult;
      return h("div", { className: "qi-footer" }, [
        button(backToHistory ? "返回记录" : "返回首页", "qi-button", () => {
          if (backToHistory) {
            state.stage = "history";
            historyViewResult = null;
            resultDetailBackStage = "home";
            renderPanel();
          } else {
            returnToHome();
          }
        }, { icon: "retry" }),
        detailResult?.jobId
          ? button(
              "打开文件夹",
              "qi-button",
              () => void openResultFolder(detailResult),
              { icon: "folder", title: "在文件资源管理器中定位该次生成的结果图片" },
            )
          : null,
        h("div", { className: "qi-spacer" }),
        button("关闭", "qi-button", closePanel),
        button("继续生成", "qi-button is-primary", () => {
          state.stage = "summary";
          renderPanel();
          ctx.setTimeout(() => panel.querySelector("[data-qi-prompt]")?.focus(), 30);
        }, {
          icon: "spark",
        }),
      ]);
    }
    if (state.stage === "summary") {
      const localGeneration = generationMetaForConversation();
      const anyGenerationRunning = Boolean(activeJobId || launchPending);
      const anotherConversationGenerating = anyGenerationRunning && !localGeneration;
      const conversationNotice = generationNoticesByConversation.get(
        activeConversationKey || fallbackConversationKey(),
      );
      const failureText =
        localGeneration
          ? generationError
          : conversationNotice?.type === "error"
            ? conversationNotice.message
            : "";
      const status = h("div", {
        className: `qi-status${failureText ? " is-error" : ""}`,
        text: localGeneration
          ? failureText || generationStatus
          : anotherConversationGenerating
            ? "另一个会话正在生成，请等待其完成"
            : failureText,
      });
      status.setAttribute("data-qi-status", "true");
      const generating = Boolean(localGeneration);
      const generate = button(
        generating ? "生成中…" : anotherConversationGenerating ? "等待其他生成完成" : "确认并生成",
        "qi-button is-primary",
        () => void startGeneration(),
        {
        icon: anyGenerationRunning ? null : "spark",
        disabled: anyGenerationRunning || !canGenerate(),
      });
      generate.setAttribute("data-qi-generate", "true");
      return h("div", { className: "qi-footer" }, [
        button("返回设置", "qi-button", () => {
          state.stage = "select";
          state.step = 2;
          renderPanel();
        }, { icon: "back" }),
        status,
        generating ? h("div", { className: "qi-progress-ring" }) : null,
        h("div", { className: "qi-spacer" }),
        localGeneration
          ? button("取消请求", "qi-button is-danger", () => void cancelGeneration())
          : null,
        generate,
      ]);
    }
    if (state.step === 0) {
      return h("div", { className: "qi-footer" }, [
        h("div", { className: "qi-spacer" }),
        button("下一步：功能", "qi-button is-primary", () => {
          state.step = 1;
          renderPanel();
        }, { icon: "chevron" }),
      ]);
    }
    if (state.step === 1) {
      return h("div", { className: "qi-footer" }, [
        button("上一步", "qi-button", () => {
          state.step = 0;
          renderPanel();
        }, { icon: "back" }),
        h("div", { className: "qi-spacer" }),
        button("下一步：参数", "qi-button is-primary", () => {
          state.step = 2;
          renderPanel();
        }, { icon: "chevron" }),
      ]);
    }
    return h("div", { className: "qi-footer" }, [
      button("上一步", "qi-button", () => {
        state.step = 1;
        renderPanel();
      }, { icon: "back" }),
      h("div", { className: "qi-spacer" }),
      button("完成设置", "qi-button is-primary", () => {
        state.stage = "summary";
        normalizeState();
        persistDraft();
        renderPanel();
      }, { icon: "check" }),
    ]);
  }

  function canGenerate() {
    const model = currentModel();
    if (!state.prompt.trim()) return false;
    if (state.mode === "image-edit" && (state.references.length < 1 || state.references.length > model.maxImages)) return false;
    return true;
  }

  function updateGenerateButton() {
    const buttonElement = panel.querySelector("[data-qi-generate]");
    if (buttonElement) buttonElement.disabled = Boolean(activeJobId || launchPending) || !canGenerate();
    const counter = panel.querySelector(".qi-prompt-head > span:last-child");
    if (counter) counter.textContent = `${state.prompt.length} 字符`;
    const status = panel.querySelector("[data-qi-status]");
    if (status) {
      const localGeneration = generationMetaForConversation();
      const anotherConversationGenerating = Boolean(activeJobId || launchPending) && !localGeneration;
      const notice = generationNoticesByConversation.get(
        activeConversationKey || fallbackConversationKey(),
      );
      const failureText =
        localGeneration
          ? generationError
          : notice?.type === "error"
            ? notice.message
            : "";
      status.textContent = localGeneration
        ? failureText || generationStatus
        : anotherConversationGenerating
          ? "另一个会话正在生成，请等待其完成"
          : failureText;
      status.classList.toggle("is-error", Boolean(failureText));
    }
  }

  function captureHistoryScrollAnchor() {
    if (!state.panelOpen || state.stage !== "history") return null;
    const body = panel.querySelector(".qi-body");
    if (!body) return null;
    const bodyRect = body.getBoundingClientRect();
    const cards = [...body.querySelectorAll(".qi-history-card[data-qi-history-id]")];
    const anchor = cards.find((card) => card.getBoundingClientRect().bottom > bodyRect.top + 1);
    return {
      scrollTop: body.scrollTop,
      jobId: anchor?.getAttribute("data-qi-history-id") || "",
      offsetTop: anchor ? anchor.getBoundingClientRect().top - bodyRect.top : 0,
    };
  }

  function restoreHistoryScrollAnchor(anchor) {
    if (!anchor || !state.panelOpen || state.stage !== "history") return;
    const body = panel.querySelector(".qi-body");
    if (!body) return;
    if (anchor.jobId) {
      const card = [...body.querySelectorAll(".qi-history-card[data-qi-history-id]")].find(
        (item) => item.getAttribute("data-qi-history-id") === anchor.jobId,
      );
      if (card) {
        const bodyRect = body.getBoundingClientRect();
        const currentOffset = card.getBoundingClientRect().top - bodyRect.top;
        body.scrollTop += currentOffset - anchor.offsetTop;
        return;
      }
    }
    body.scrollTop = anchor.scrollTop;
  }

  function renderPanel() {
    const historyScrollAnchor =
      state.panelOpen && state.stage === "history" ? captureHistoryScrollAnchor() : null;
    normalizeState();
    panel.innerHTML = "";
    panel.append(renderHeader());
    const body = h("div", { className: "qi-body" });
    if (state.stage === "home") {
      body.append(...renderHomeBody());
    } else if (state.stage === "history") {
      body.append(...renderHistoryBody());
    } else if (state.stage === "select") {
      body.append(renderSteps());
      if (state.step === 0) body.append(...renderModelStep());
      else if (state.step === 1) body.append(...renderFunctionStep());
      else body.append(...renderParameterStep());
    } else if (state.stage === "summary") {
      body.append(...renderSummaryBody());
    } else {
      body.append(...renderResultBody());
    }
    panel.append(body, renderFooter());
    const deleteConfirmation = renderDeleteConfirmation();
    if (deleteConfirmation) panel.append(deleteConfirmation);
    if (historyScrollAnchor) {
      restoreHistoryScrollAnchor(historyScrollAnchor);
      ctx.setTimeout(() => restoreHistoryScrollAnchor(historyScrollAnchor), 0);
    }
    positionPanel();
    saveConversationPanelSnapshot();
  }

  function requestParameters() {
    return {
      n: state.n,
      size: sizeValue(),
      promptExtend: state.promptExtend,
      promptExtendMode: state.promptExtendMode,
      enableThinking: state.enableThinking,
      negativePrompt: state.negativePrompt,
      forceRgba: state.forceRgba,
      consistentEdit: state.consistentEdit,
      seed: state.seed,
      watermark: state.watermark,
    };
  }

  async function startGeneration() {
    if (activeJobId || launchPending || !canGenerate()) return;
    normalizeState();
    const anchor = {
      conversationKey: draftConversationKey(),
      turnKey: latestTurnKeyFromDom(),
      returnedHome: false,
      startedAt: Date.now(),
    };
    pendingGenerationMeta = anchor;
    generationNoticesByConversation.delete(anchor.conversationKey);
    generationError = "";
    launchPending = true;
    generationStatus = "正在准备请求…";
    renderPanel();
    try {
      const response = await ctx.backend.call("startGeneration", {
        modelId: state.modelId,
        mode: state.mode,
        prompt: state.prompt,
        parameters: requestParameters(),
        references: state.references.map((reference) => ({
          referenceId: reference.referenceId || "",
          kind: reference.kind,
          name: reference.name,
          size: reference.size || reference.bytes || 0,
          bytes: reference.bytes || reference.size || 0,
          type: reference.type || reference.mime || "",
          mime: reference.type || reference.mime || "",
          dataUrl: reference.referenceId ? "" : reference.dataUrl || "",
        })),
      });
      const reserved = pendingGenerationMeta || anchor;
      activeJobId = response.jobId;
      activeGenerationMeta = { ...reserved, jobId: response.jobId };
      pendingGenerationMeta = null;
      launchPending = false;
      generationStatus =
        response.transport === "temporary-file-service"
          ? `请求体超过阈值，正在上传 ${response.uploadCount || 0} 张参考图…`
          : "请求体未超过阈值，正在直接调用 DashScope…";
      if (state.panelOpen && activeConversationKey === activeGenerationMeta.conversationKey) renderPanel();
    } catch (error) {
      const failedMeta = pendingGenerationMeta || anchor;
      pendingGenerationMeta = null;
      launchPending = false;
      generationStatus = "";
      generationError = error?.message || "无法启动生成请求";
      generationNoticesByConversation.set(failedMeta.conversationKey, {
        type: "error",
        message: generationError,
      });
      if (state.panelOpen && activeConversationKey === failedMeta.conversationKey) renderPanel();
      ctx.toast(generationError, { type: "error" });
    }
  }

  async function cancelGeneration() {
    if (!activeJobId) return;
    try {
      await ctx.backend.call("cancelGeneration", { jobId: activeJobId });
      generationStatus = "正在取消…";
      renderPanel();
    } catch (error) {
      ctx.toast(error?.message || "取消失败", { type: "error" });
    }
  }

  function handleGenerationUpdate(update) {
    if (!update || update.jobId !== activeJobId) return;
    const meta =
      activeGenerationMeta || {
        jobId: update.jobId,
        conversationKey: activeConversationKey || fallbackConversationKey(),
        turnKey: latestTurnKeyFromDom(),
        returnedHome: false,
        startedAt: Date.now(),
      };
    const belongsToActiveConversation = activeConversationKey === meta.conversationKey;
    if (update.status === "queued") {
      generationStatus = "请求已排队…";
    } else if (update.status === "uploading") {
      generationStatus = update.stage || "正在上传参考图到百炼临时存储…";
    } else if (update.status === "requesting") {
      generationStatus = update.stage || "正在调用 DashScope 同步接口…";
    } else if (update.status === "downloading") {
      generationStatus = update.total
        ? `正在保存结果 ${update.completed || 0}/${update.total}…`
        : "正在下载并保存生成图片…";
    } else if (update.status === "completed") {
      const turnKey = meta.turnKey || (belongsToActiveConversation ? latestTurnKeyFromDom() : "");
      const result = {
        ...update.result,
        conversationKey: meta.conversationKey,
        turnKey,
        cardOrder: Date.now(),
      };
      activeJobId = null;
      activeGenerationMeta = null;
      generationStatus = "";
      generationError = "";
      lastResult = result;
      pendingResultRevealJobId = result.jobId;
      addPinnedResult(result);
      ctx.storage.set("lastResult", resultForStorage(lastResult));
      if (historyLoaded) {
        const existed = historyEntries.some((entry) => entry?.jobId === result.jobId);
        const historyEntry = {
          ...resultForStorage(result),
          downloadExpiresAt: new Date(downloadExpiresAt(result)).toISOString(),
          downloadAvailable: true,
        };
        historyEntries = [
          historyEntry,
          ...historyEntries.filter((entry) => entry?.jobId !== result.jobId),
        ];
        historyTotal = Math.max(historyEntries.length, historyTotal + (existed ? 0 : 1));
        historyHasMore = historyEntries.length < historyTotal;
      }

      if (meta.returnedHome) {
        generationNoticesByConversation.set(meta.conversationKey, {
          type: "success",
          result,
        });
      } else {
        const snapshot = conversationPanelStates.get(meta.conversationKey);
        if (snapshot?.stage === "summary") {
          conversationPanelStates.set(meta.conversationKey, {
            ...snapshot,
            stage: "result",
            historyJobId: result.jobId,
            resultBackStage: "home",
          });
        }
      }

      if (belongsToActiveConversation && state.panelOpen && !meta.returnedHome && state.stage === "summary") {
        historyViewResult = result;
        resultDetailBackStage = "home";
        state.stage = "result";
        state.prompt = "";
        for (const reference of state.references) {
          if (String(reference?.previewUrl || "").startsWith("blob:")) {
            URL.revokeObjectURL(reference.previewUrl);
          }
        }
        state.references = [];
        detachedDraftNotice = false;
        persistDraft();
      }

      if (belongsToActiveConversation && state.panelOpen) renderPanel();
      paintResultSlot();
      void hydrateSavedImages(result);
      ctx.toast(`已生成 ${result.images?.length || 0} 张图片`, { type: "success" });
      return;
    } else if (update.status === "failed") {
      const message = `${update.code || "请求失败"}：${update.message || "未知错误"}${update.requestId ? `（请求 ID：${update.requestId}）` : ""}`;
      activeJobId = null;
      activeGenerationMeta = null;
      generationStatus = "";
      generationError = message;
      generationNoticesByConversation.set(meta.conversationKey, {
        type: "error",
        message,
      });
      ctx.toast(message, { type: "error" });
    }
    if (state.panelOpen && belongsToActiveConversation) renderPanel();
  }

  function createThreadResultCard(result) {
    const model = MODELS.find((item) => item.id === result.modelId);
    const grid = h("div", { className: "qi-thread-grid" });
    (result.images || []).slice(0, 6).forEach((image, index) => {
      const src = image.localDataUrl || image.sourceUrl || "";
      const imageElement = h("img", {
        attrs: {
          src,
          alt: `Qwen Image 结果 ${index + 1}`,
          loading: "lazy",
        },
      });
      const viewerButton = h("button", {
        type: "button",
        className: "qi-thread-image-button",
        ariaLabel: `查看生成图片 ${index + 1}`,
      }, [
        imageElement,
        h("span", { className: "qi-thread-image-hint", text: "点击查看大图" }),
      ]);
      viewerButton.addEventListener("click", () => openImageViewer(result, index, src || imageElement.src));
      grid.append(viewerButton);
    });
    const open = button(
      "查看结果",
      "qi-button is-primary",
      () => {
        openPanel({
          stage: "result",
          result,
          resultBackStage: "home",
        });
        void hydrateSavedImages(result);
      },
      { icon: "image" },
    );
    const regenerate = button("继续生成", "qi-button", () => openPanel({ stage: "summary" }), { icon: "spark" });
    const card = h("div", { className: "qi-thread-card" }, [
      h("div", { className: "qi-thread-head" }, [
        h("div", { className: "qi-thread-logo" }, icon("spark")),
        h("div", { className: "qi-thread-title" }, [
          `Qwen Image 生成完成 · ${model?.name || result.modelId}`,
          h("small", { text: result.prompt || "" }),
        ]),
      ]),
      grid,
      h("div", { className: "qi-thread-actions" }, [open, regenerate]),
      createDownloadUrlElement(result, 0, { compact: true }),
    ]);
    card.setAttribute("data-qi-result-job", result.jobId);
    return card;
  }

  function paintResultSlot() {
    const connected = [];
    for (const container of [...slotContainers]) {
      if (!container.isConnected) {
        slotContainers.delete(container);
        continue;
      }
      container.innerHTML = "";
      container.hidden = true;
      connected.push(container);
    }
    if (!connected.length) return;

    connected.sort((a, b) => {
      if (a === b) return 0;
      const position = a.compareDocumentPosition(b);
      if (position & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
      if (position & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      return 0;
    });
    const conversationKey = activeConversationKey || fallbackConversationKey();
    const conversationDrafts = draftPromptsByConversation.get(conversationKey) || [];
    let revealCard = null;
    for (const container of connected) {
      const turnKey = slotTurnKeys.get(container) || "";
      if (!turnKey) continue;
      const resultMatches = pinnedResults
        .filter(
          (result) =>
            result?.conversationKey === conversationKey &&
            result?.turnKey === turnKey &&
            result?.jobId,
        )
        .sort(
          (left, right) =>
            (Number(left.cardOrder) || Date.parse(left.createdAt) || 0) -
            (Number(right.cardOrder) || Date.parse(right.createdAt) || 0),
        );
      const draftMatches = conversationDrafts.filter((entry) => entry?.turnKey === turnKey);
      const messages = [
        ...resultMatches.map((result) => ({
          type: "result",
          value: result,
          order: Number(result.cardOrder) || Date.parse(result.createdAt) || 0,
        })),
        ...draftMatches.map((entry) => ({
          type: "draft",
          value: entry,
          order: Date.parse(entry.createdAt) || 0,
        })),
      ].sort((left, right) => left.order - right.order);
      if (!messages.length) continue;
      container.hidden = false;
      for (const message of messages) {
        const card =
          message.type === "draft"
            ? createDraftMessageCard(message.value)
            : createThreadResultCard(message.value);
        container.append(card);
        if (message.type === "result" && message.value.jobId === pendingResultRevealJobId) {
          revealCard = card;
        }
      }
    }
    if (revealCard) {
      const jobId = pendingResultRevealJobId;
      pendingResultRevealJobId = "";
      ctx.setTimeout(() => {
        if (revealCard.isConnected) revealCard.scrollIntoView({ block: "nearest", inline: "nearest" });
      }, 60);
      return jobId;
    }
  }

  function findPlusMenuButton() {
    return (
      document.querySelector('button[aria-label="添加文件等内容"]') ||
      document.querySelector('button[aria-label="Add files and more"]') ||
      document.querySelector('button[data-composer-navigation-target="add-context"]')
    );
  }

  function visible(element) {
    if (!element || element.hidden) return false;
    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  let plusMenuActiveElement = null;
  let plusMenuActiveKey = "";

  function findOpenPlusMenuRoot() {
    const plus = findPlusMenuButton();
    if (!plus || plus.getAttribute("aria-expanded") !== "true") return null;
    const scrollAreas = [...document.querySelectorAll("[data-mention-list-scroll-area]")].filter(
      (element) => visible(element) && !element.closest(`#${PANEL_ID}`),
    );
    if (scrollAreas.length) return scrollAreas[scrollAreas.length - 1];
    const exact = [...document.querySelectorAll('[role="menu"]')].filter(
      (element) => visible(element) && !element.closest(`#${PANEL_ID}`),
    );
    if (exact.length) return exact.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
    return null;
  }

  function findOpenPlusMenu() {
    const plus = findPlusMenuButton();
    if (!plus || plus.getAttribute("aria-expanded") !== "true") return null;
    const root = findOpenPlusMenuRoot();
    if (root) {
      const plugins = [
        ...root.querySelectorAll('[data-mention-section-id="plugins"] [data-mention-section-items="true"]'),
      ].filter(visible);
      if (plugins.length) return plugins[plugins.length - 1];
      return root;
    }
    const plusRect = plus.getBoundingClientRect();
    const candidates = [
      ...document.querySelectorAll(
        '[data-radix-popper-content-wrapper], [data-state="open"], [role="dialog"], [role="listbox"]',
      ),
    ].filter((element) => {
      if (!visible(element) || element.closest(`#${PANEL_ID}`) || element === plus) return false;
      const rect = element.getBoundingClientRect();
      return rect.width >= 150 && rect.width <= 520 && rect.height >= 60 && Math.abs(rect.left - plusRect.left) < 180;
    });
    return candidates.sort((a, b) => {
      const aArea = a.getBoundingClientRect().width * a.getBoundingClientRect().height;
      const bArea = b.getBoundingClientRect().width * b.getBoundingClientRect().height;
      return aArea - bArea;
    })[0] || null;
  }

  function getVisiblePlusMenuItems() {
    const root = findOpenPlusMenuRoot();
    if (!root) return [];
    return [...root.querySelectorAll('[data-list-navigation-item="true"]')].filter(visible);
  }

  function plusMenuItemKey(item) {
    if (!item) return "";
    if (item.id === PLUS_ITEM_ID) return PLUS_ITEM_ID;
    return (item.textContent || "").replace(/\s+/g, " ").trim();
  }

  function clearPlusMenuActive() {
    const root = findOpenPlusMenuRoot();
    const items = root
      ? [...root.querySelectorAll('[data-list-navigation-item="true"]')]
      : [];
    for (const element of [...items, ...document.querySelectorAll(".qi-menu-active")]) {
      element.classList.remove("qi-menu-active");
      element.removeAttribute("aria-current");
    }
    const plusItem = document.getElementById(PLUS_ITEM_ID);
    plusItem?.classList.remove("is-active");
    plusItem?.removeAttribute("aria-current");
    if (document.activeElement?.closest?.('[data-list-navigation-item="true"]')) {
      document.activeElement.blur();
    }
    plusMenuActiveElement = null;
    plusMenuActiveKey = "";
  }

  function setPlusMenuActive(item, options = {}) {
    if (!item) return;
    const root = findOpenPlusMenuRoot();
    const items = root
      ? [...root.querySelectorAll('[data-list-navigation-item="true"]')]
      : [item];
    for (const element of items) {
      element.classList.remove("qi-menu-active");
      element.classList.remove("is-active");
      if (element !== item) element.removeAttribute("aria-current");
    }
    item.classList.add("qi-menu-active");
    item.setAttribute("aria-current", "true");
    if (item.id === PLUS_ITEM_ID) item.classList.add("is-active");
    else item.classList.remove("is-active");
    const focusedItem = document.activeElement?.closest?.('[data-list-navigation-item="true"]');
    if (focusedItem && focusedItem !== item) {
      document.activeElement.blur();
    }
    plusMenuActiveElement = item;
    plusMenuActiveKey = plusMenuItemKey(item);
    if (options.scroll) item.scrollIntoView({ block: "nearest" });
  }

  function restorePlusMenuActive() {
    const items = getVisiblePlusMenuItems();
    if (!items.length) return;
    if (plusMenuActiveKey) {
      const matching = items.find((item) => plusMenuItemKey(item) === plusMenuActiveKey);
      if (matching) {
        if (plusMenuActiveElement !== matching || !matching.classList.contains("qi-menu-active")) {
          setPlusMenuActive(matching);
        }
        return;
      }
      clearPlusMenuActive();
      return;
    }
    const active =
      items.find((item) => item.getAttribute("aria-current") === "true") ||
      document.activeElement?.closest?.('[data-list-navigation-item="true"]');
    if (active && items.includes(active)) setPlusMenuActive(active);
  }

  function createPlusMenuItem() {
    const item = owned(h("button", {
      type: "button",
      className: "qi-plus-item",
      attrs: { "data-list-navigation-item": "true" },
    }, [
      h("span", { className: "qi-plus-icon" }, icon("spark")),
      h("span", { className: "qi-plus-copy" }, [
        h("span", { className: "qi-plus-title", text: "Qwen Image" }),
        h("span", { className: "qi-plus-desc", text: "调用通义千问图像生成与编辑" }),
      ]),
    ]));
    item.id = PLUS_ITEM_ID;
    item.setAttribute("role", "menuitem");
    item.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const plus = findPlusMenuButton();
      if (plus?.getAttribute("aria-expanded") === "true") plus.click();
      ctx.setTimeout(() => openPanel({ stage: "home", step: 0 }), 30);
    });
    return item;
  }

  function syncPlusMenuItem() {
    const existing = document.getElementById(PLUS_ITEM_ID);
    const menu = findOpenPlusMenu();
    if (!menu) {
      existing?.remove();
      clearPlusMenuActive();
      return;
    }
    if (existing && menu.contains(existing)) {
      restorePlusMenuActive();
      return;
    }
    existing?.remove();
    const item = createPlusMenuItem();
    menu.prepend(item);
    if (plusMenuActiveKey === PLUS_ITEM_ID) setPlusMenuActive(item);
    restorePlusMenuActive();
  }

  function injectDocsVariables() {
    const root = document.documentElement;
    if (!root.style.getPropertyValue("--qi-accent")) {
      root.style.setProperty("--qi-accent", "#4f8cff");
      root.style.setProperty("--qi-accent-2", "#7c5cff");
    }
    return () => {
      root.style.removeProperty("--qi-accent");
      root.style.removeProperty("--qi-accent-2");
    };
  }

  ctx.effect(() => {
    const styleCleanup = addStyle();
    const variableCleanup = injectDocsVariables();
    const abort = new AbortController();
    let suppressClickUntil = 0;
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (!imageViewer.hidden) {
          const viewerClose = imageViewer.querySelector(".qi-viewer-close");
          if (viewerClose) {
            const viewerCloseRect = viewerClose.getBoundingClientRect();
            const viewerCloseHit =
              viewerClose.contains(event.target) ||
              (event.clientX >= viewerCloseRect.left - 5 &&
                event.clientX <= viewerCloseRect.right + 5 &&
                event.clientY >= viewerCloseRect.top - 5 &&
                event.clientY <= viewerCloseRect.bottom + 5);
            if (viewerCloseHit) {
              suppressClickUntil = performance.now() + 600;
              event.preventDefault();
              event.stopImmediatePropagation();
              closeImageViewer();
              return;
            }
          }
        }
        if (!state.panelOpen) return;
        const close = panel.querySelector("[data-qi-close-panel]");
        if (!close) return;
        const rect = close.getBoundingClientRect();
        const withinExpandedHitArea =
          event.clientX >= rect.left - 4 &&
          event.clientX <= rect.right + 4 &&
          event.clientY >= rect.top - 4 &&
          event.clientY <= rect.bottom + 4;
        if (!close.contains(event.target) && !withinExpandedHitArea) return;
        suppressClickUntil = performance.now() + 600;
        event.preventDefault();
        event.stopImmediatePropagation();
        closePanel();
      },
      { capture: true, signal: abort.signal },
    );
    document.addEventListener(
      "mouseover",
      (event) => {
        const root = findOpenPlusMenuRoot();
        if (!root) return;
        const item = event.target?.closest?.('[data-list-navigation-item="true"]');
        if (!item || !root.contains(item) || !visible(item)) return;
        if (item !== plusMenuActiveElement) setPlusMenuActive(item);
      },
      { capture: true, signal: abort.signal },
    );
    document.addEventListener(
      "click",
      (event) => {
        if (performance.now() < suppressClickUntil) {
          suppressClickUntil = 0;
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        ctx.setTimeout(syncPlusMenuItem, 50);
        ctx.setTimeout(syncPlusMenuItem, 180);
      },
      { capture: true, signal: abort.signal },
    );
    document.addEventListener(
      "keydown",
      (event) => {
        if (!maskEditor.hidden && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
          event.preventDefault();
          if (event.shiftKey) void redoMaskStroke();
          else void undoMaskStroke();
          return;
        }
        if (event.key === "Escape" && !maskEditor.hidden) {
          closeMaskEditor();
          return;
        }
        if (event.key === "Escape" && !imageViewer.hidden) {
          closeImageViewer();
          return;
        }
        if (event.key === "Escape" && deleteConfirmationJobIds.length) {
          event.preventDefault();
          cancelDeleteHistory();
          return;
        }
        if (event.key === "Escape" && state.panelOpen && !activeJobId) closePanel();
      },
      { signal: abort.signal },
    );
    window.addEventListener(
      "keydown",
      (event) => {
        const menuRoot = findOpenPlusMenuRoot();
        if (
          !menuRoot ||
          event.isComposing ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          !["ArrowDown", "ArrowUp", "Enter"].includes(event.key)
        ) {
          return;
        }
        const items = getVisiblePlusMenuItems();
        if (!items.length) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          event.stopImmediatePropagation();
          let index = items.indexOf(plusMenuActiveElement);
          if (index < 0) index = event.key === "ArrowDown" ? -1 : 0;
          const nextIndex =
            event.key === "ArrowDown"
              ? (index + 1 + items.length) % items.length
              : (index - 1 + items.length) % items.length;
          setPlusMenuActive(items[nextIndex], { scroll: true });
          return;
        }
        let active =
          plusMenuActiveElement && items.includes(plusMenuActiveElement)
            ? plusMenuActiveElement
            : document.activeElement?.closest?.('[data-list-navigation-item="true"]');
        if (!active || !items.includes(active)) active = items[0];
        event.preventDefault();
        event.stopImmediatePropagation();
        setPlusMenuActive(active, { scroll: true });
        active.click();
      },
      { capture: true, signal: abort.signal },
    );
    window.addEventListener(
      "resize",
      () => {
        positionPanel();
        syncPlusMenuItem();
        fitMaskCanvas();
      },
      { signal: abort.signal },
    );
    window.addEventListener("scroll", () => positionPanel(), { capture: true, passive: true, signal: abort.signal });
    return () => {
      abort.abort();
      styleCleanup();
      variableCleanup();
      panel.remove();
      imageViewer.remove();
      maskEditor.remove();
      document.getElementById(PLUS_ITEM_ID)?.remove();
    };
  });

  const stopScan = ctx.onScan(() => {
    syncConversationScopeFromDom();
    syncPlusMenuItem();
    positionPanel();
    paintResultSlot();
  }, { phase: "deferred" });
  cleanupCallbacks.push(stopScan);

  panel.addEventListener("paste", (event) => {
    const imageFiles = [...(event.clipboardData?.files || [])].filter((file) => file.type.startsWith("image/"));
    if (!imageFiles.length || state.mode !== "image-edit") return;
    event.preventDefault();
    void addFiles(imageFiles);
  });
  panel.addEventListener("dragover", (event) => {
    if (state.mode !== "image-edit" || state.stage !== "summary") return;
    if ([...(event.dataTransfer?.items || [])].some((item) => item.type.startsWith("image/"))) {
      event.preventDefault();
      panel.style.borderColor = "var(--qi-accent)";
    }
  });
  panel.addEventListener("dragleave", () => {
    panel.style.borderColor = "";
  });
  panel.addEventListener("drop", (event) => {
    panel.style.borderColor = "";
    const files = [...(event.dataTransfer?.files || [])].filter((file) => file.type.startsWith("image/"));
    if (!files.length) return;
    event.preventDefault();
    void addFiles(files);
  });
  imageViewer.addEventListener("click", (event) => {
    if (event.target === imageViewer) closeImageViewer();
  });
  imageViewer.addEventListener(
    "wheel",
    (event) => {
      if (imageViewer.hidden || !viewerActiveImage) return;
      event.preventDefault();
      const normalizedDelta =
        event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * 120 : event.deltaY;
      const delta = Math.max(-240, Math.min(240, normalizedDelta));
      const previousZoom = viewerZoom;
      const nextZoom = Math.max(0.25, Math.min(8, previousZoom * Math.exp(-delta * 0.002)));
      if (Math.abs(nextZoom - previousZoom) < 0.0001) return;
      if (nextZoom <= 1.0001) {
        viewerPanX = 0;
        viewerPanY = 0;
      } else {
        const rect = viewerActiveImage.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const ratio = nextZoom / previousZoom;
        viewerPanX += (event.clientX - centerX) * (1 - ratio);
        viewerPanY += (event.clientY - centerY) * (1 - ratio);
      }
      viewerZoom = nextZoom;
      applyViewerTransform();
    },
    { capture: true, passive: false },
  );

  ctx.backend.on("generation:update", handleGenerationUpdate);
  ctx.backend.on("draft/prepared", handleDraftPrepared);

  const conversationScopeDecoration = ctx.registerMessageDecoration({
    roles: ["user", "assistant"],
    render({ message }) {
      if (message?.conversationId) noteConversationId(message.conversationId);
    },
  });

  const resultSlot = ctx.registerSlot({
    slot: "turn.after",
    render({ container, turnKey }) {
      const resolvedTurnKey =
        turnKey || container.closest("[data-turn-key]")?.getAttribute("data-turn-key") || "";
      if (resolvedTurnKey) slotTurnKeys.set(container, String(resolvedTurnKey));
      slotContainers.add(container);
      paintResultSlot();
    },
  });

  ctx.effect(() => () => {
    conversationScopeDecoration?.dispose?.();
    resultSlot?.dispose?.();
    for (const cleanup of cleanupCallbacks) {
      try {
        cleanup?.();
      } catch {
        // Ignore extension teardown races.
      }
    }
  });

  syncConversationScopeFromDom();
  if (!activeConversationKey) activeConversationKey = fallbackConversationKey();
  normalizeState();
  document.getElementById("qi-debug-navigation")?.remove();
  buildMaskEditor();
  void refreshStatus();
  const pinnedResultIds = new Set();
  for (const result of pinnedResults) {
    pinnedResultIds.add(result?.jobId);
    if (result?.images?.some((image) => image.sourceUrl && !image.localDataUrl)) {
      void hydrateSavedImages(result);
    }
  }
  if (
    lastResult?.jobId &&
    !pinnedResultIds.has(lastResult.jobId) &&
    lastResult.images?.some((image) => image.sourceUrl && !image.localDataUrl)
  ) {
    void hydrateSavedImages(lastResult);
  }
});
