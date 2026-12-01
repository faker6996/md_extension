export interface PdfViewerScriptOptions {
  pdfUri: string;
  pdfWorkerUri: string;
  pdfImagesUri: string;
  cMapUrl?: string;
  standardFontDataUrl?: string;
  wasmUrl?: string;
  iccUrl?: string;
}

function serializeForInlineScript(value: string): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildPdfViewerScript(options: PdfViewerScriptOptions): string {
  return `
    (() => {
      'use strict';

      let currentPdfUrl = ${serializeForInlineScript(options.pdfUri)};
      const workerUrl = ${serializeForInlineScript(options.pdfWorkerUri)};
      const imageResourcesPath = ${serializeForInlineScript(options.pdfImagesUri)};
      const cMapUrl = ${serializeForInlineScript(options.cMapUrl ?? '')};
      const standardFontDataUrl = ${serializeForInlineScript(options.standardFontDataUrl ?? '')};
      const wasmUrl = ${serializeForInlineScript(options.wasmUrl ?? '')};
      const iccUrl = ${serializeForInlineScript(options.iccUrl ?? '')};

      const loading = document.getElementById('loading');
      const loadingText = document.getElementById('loadingText');
      const errorPanel = document.getElementById('errorPanel');
      const errorMessage = document.getElementById('errorMessage');
      const passwordPanel = document.getElementById('passwordPanel');
      const passwordMessage = document.getElementById('passwordMessage');
      const passwordForm = document.getElementById('passwordForm');
      const passwordInput = document.getElementById('passwordInput');
      const passwordCancel = document.getElementById('passwordCancel');
      const viewerContainer = document.getElementById('viewerContainer');
      const viewerElement = document.getElementById('viewer');
      const currentPageInput = document.getElementById('currentPage');
      const totalPagesSpan = document.getElementById('totalPages');
      const zoomLevelSpan = document.getElementById('zoomLevel');
      const prevBtn = document.getElementById('prevBtn');
      const nextBtn = document.getElementById('nextBtn');
      const zoomOutBtn = document.getElementById('zoomOut');
      const zoomInBtn = document.getElementById('zoomIn');
      const fitWidthBtn = document.getElementById('fitWidth');
      const fitPageBtn = document.getElementById('fitPage');
      const rotateBtn = document.getElementById('rotateBtn');
      const darkModeBtn = document.getElementById('darkModeBtn');
      const outlineToggleBtn = document.getElementById('outlineToggle');
      const outlineSidebar = document.getElementById('outlineSidebar');
      const outlineTree = document.getElementById('outlineTree');
      const openSystemBtn = document.getElementById('openSystemBtn');
      const searchInput = document.getElementById('searchInput');
      const searchPrevBtn = document.getElementById('searchPrev');
      const searchNextBtn = document.getElementById('searchNext');
      const searchInfo = document.getElementById('searchInfo');
      const reloadBtn = document.getElementById('reloadBtn');
      const retryBtn = document.getElementById('retryBtn');

      const NAMED_SCALES = new Set(['auto', 'page-actual', 'page-fit', 'page-height', 'page-width']);
      const RESIZE_FIT_SCALES = new Set(['auto', 'page-fit', 'page-height', 'page-width']);

      const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;
      const viewerAbortController = new AbortController();
      let eventBus = null;
      let linkService = null;
      let findController = null;
      let pdfDocument = null;
      let pdfViewer = null;
      let loadingTask = null;
      let pendingPasswordUpdate = null;
      let searchTimeout = null;
      let resizeTimeout = null;
      let renderGuardTimeout = null;
      let resizeObserver = null;
      let workerBlobUrl = null;
      let workerInitPromise = null;
      let loadGeneration = 0;
      let activeScaleMode = 'page-width';
      let pendingScaleOnVisible = null;
      let pendingRestoreState = null;
      let lastContainerWidth = 0;
      let lastDispatchedQuery = '';
      let dataRequestSeq = 0;
      const pendingDataRequests = new Map();

      function isNamedScale(value) {
        return typeof value === 'string' && NAMED_SCALES.has(value);
      }

      function normalizeScaleValue(value) {
        if (isNamedScale(value)) {
          return value;
        }
        const numeric = Number(value);
        if (Number.isFinite(numeric) && numeric >= 0.1 && numeric <= 10) {
          return String(numeric);
        }
        return 'page-width';
      }

      function hasLoadedDocument() {
        return Boolean(pdfDocument && pdfViewer && pdfViewer.pagesCount > 0);
      }

      function getStoredState() {
        return vscode?.getState?.() ?? {};
      }

      function storeState(update) {
        if (!vscode?.setState) {
          return;
        }
        vscode.setState({ ...getStoredState(), ...update });
      }

      function clearRenderGuardTimeout() {
        if (renderGuardTimeout) {
          clearTimeout(renderGuardTimeout);
          renderGuardTimeout = null;
        }
      }

      function showLoading(message) {
        loadingText.textContent = message;
        loading.hidden = false;
        errorPanel.hidden = true;
      }

      function hideLoading() {
        clearRenderGuardTimeout();
        loading.hidden = true;
      }

      function getFriendlyError(error) {
        const name = error?.name ?? '';
        if (name === 'InvalidPDFException') {
          return 'The file is invalid or corrupted.';
        }
        if (name === 'MissingPDFException') {
          return 'The PDF file no longer exists or cannot be read.';
        }
        if (name === 'UnexpectedResponseException') {
          return 'The PDF could not be read from the workspace.';
        }
        if (name === 'PasswordException') {
          return 'A valid password is required to open this PDF.';
        }
        return error?.message || 'An unexpected error occurred while loading the PDF.';
      }

      function showError(error) {
        hideLoading();
        passwordPanel.hidden = true;
        errorMessage.textContent = getFriendlyError(error);
        errorPanel.hidden = false;
        viewerContainer.setAttribute('aria-busy', 'false');
      }

      function setViewerControlsEnabled(enabled) {
        currentPageInput.disabled = !enabled;
        zoomOutBtn.disabled = !enabled;
        zoomInBtn.disabled = !enabled;
        fitWidthBtn.disabled = !enabled;
        if (fitPageBtn) {
          fitPageBtn.disabled = !enabled;
        }
        if (rotateBtn) {
          rotateBtn.disabled = !enabled;
        }
        if (outlineToggleBtn) {
          outlineToggleBtn.disabled = !enabled;
        }
        searchInput.disabled = !enabled;
        if (!enabled) {
          searchPrevBtn.disabled = true;
          searchNextBtn.disabled = true;
        }
        updateNavigationControls();
      }

      function applyDarkReadingMode(enabled) {
        const active = Boolean(enabled);
        viewerContainer.classList.toggle('dark-reading', active);
        if (darkModeBtn) {
          darkModeBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
      }

      function setOutlineVisible(visible) {
        if (!outlineSidebar || !outlineToggleBtn) {
          return;
        }
        const open = Boolean(visible);
        outlineSidebar.hidden = !open;
        outlineToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      }

      function buildOutlineList(items) {
        const list = document.createElement('ul');
        list.className = 'outline-list';

        for (const item of items) {
          const li = document.createElement('li');
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'outline-link';
          button.textContent = item.title || 'Untitled section';
          button.title = item.title || '';
          button.addEventListener('click', () => {
            if (item.dest && linkService) {
              void linkService.goToDestination(item.dest);
            } else if (item.url && /^(https?:|mailto:)/i.test(item.url)) {
              if (vscode?.postMessage) {
                vscode.postMessage({ type: 'openExternal', url: item.url });
              } else {
                window.open(item.url, '_blank', 'noopener,noreferrer');
              }
            }
          });
          li.appendChild(button);

          if (Array.isArray(item.items) && item.items.length > 0) {
            li.appendChild(buildOutlineList(item.items));
          }
          list.appendChild(li);
        }

        return list;
      }

      async function populateOutline(doc, generation) {
        if (!outlineTree) {
          return;
        }
        outlineTree.replaceChildren();
        try {
          const outline = await doc.getOutline();
          if (generation !== loadGeneration) {
            return;
          }
          if (Array.isArray(outline) && outline.length > 0) {
            outlineTree.appendChild(buildOutlineList(outline));
            return;
          }
        } catch {
          // Fall through to empty state.
        }

        if (generation !== loadGeneration) {
          return;
        }
        const empty = document.createElement('div');
        empty.className = 'outline-empty';
        empty.textContent = 'No outline available.';
        outlineTree.appendChild(empty);
      }

      function updateNavigationControls() {
        const pageCount = pdfViewer?.pagesCount ?? 0;
        const currentPage = pageCount > 0 ? (pdfViewer?.currentPageNumber ?? 1) : 1;
        currentPageInput.value = String(currentPage);
        currentPageInput.max = String(Math.max(pageCount, 1));
        totalPagesSpan.textContent = pageCount ? String(pageCount) : '–';
        prevBtn.disabled = !pageCount || currentPage <= 1;
        nextBtn.disabled = !pageCount || currentPage >= pageCount;
      }

      function updateZoomLevel(scale) {
        const normalizedScale = Number.isFinite(scale) ? scale : pdfViewer?.currentScale;
        if (Number.isFinite(normalizedScale) && normalizedScale > 0) {
          zoomLevelSpan.textContent = Math.round(normalizedScale * 100) + '%';
        }
      }

      function applyScaleSafely(scaleValue) {
        if (!hasLoadedDocument()) {
          return;
        }
        const normalized = normalizeScaleValue(scaleValue);
        activeScaleMode = normalized;

        if (RESIZE_FIT_SCALES.has(normalized) && viewerContainer.clientWidth <= 0) {
          pendingScaleOnVisible = normalized;
          pdfViewer.currentScale = 1;
          updateZoomLevel(1);
          return;
        }

        pendingScaleOnVisible = null;
        pdfViewer.currentScaleValue = normalized;
        updateZoomLevel(pdfViewer.currentScale);
      }

      function captureViewState() {
        const scrollHeight = Math.max(1, viewerContainer.scrollHeight);
        return {
          page: hasLoadedDocument() ? pdfViewer.currentPageNumber : Number(getStoredState()?.page) || 1,
          scale: activeScaleMode || normalizeScaleValue(getStoredState()?.scale),
          rotation: hasLoadedDocument() ? pdfViewer.pagesRotation : Number(getStoredState()?.rotation) || 0,
          scrollRatioY: viewerContainer.scrollTop / scrollHeight,
          scrollLeft: viewerContainer.scrollLeft,
          searchQuery: searchInput.value,
        };
      }

      function reloadViewer(forceFullReload) {
        if (vscode?.postMessage) {
          vscode.postMessage({ type: 'reload', force: Boolean(forceFullReload) });
          return;
        }
        void loadDocument(currentPdfUrl, { preserveState: true });
      }

      function clearFind() {
        if (searchTimeout) {
          clearTimeout(searchTimeout);
          searchTimeout = null;
        }
        lastDispatchedQuery = '';
        if (pdfViewer?.findController && eventBus) {
          eventBus.dispatch('findbarclose', { source: pdfViewer.findController });
        }
        searchInfo.textContent = '';
        searchPrevBtn.disabled = true;
        searchNextBtn.disabled = true;
      }

      function dispatchFind(type, findPrevious) {
        const query = searchInput.value;
        if (!hasLoadedDocument() || !pdfViewer?.findController || !eventBus || query.length === 0) {
          clearFind();
          return;
        }

        lastDispatchedQuery = query;
        eventBus.dispatch('find', {
          source: pdfViewer.findController,
          type,
          query,
          caseSensitive: false,
          entireWord: false,
          highlightAll: true,
          findPrevious: Boolean(findPrevious),
          matchDiacritics: false,
        });
      }

      function updateFindStatus(state, matchesCount) {
        if (searchInput.value.length === 0) {
          searchInfo.textContent = '';
          searchPrevBtn.disabled = true;
          searchNextBtn.disabled = true;
          return;
        }

        const findState = globalThis.pdfjsViewer?.FindState;
        if (findState && state === findState.PENDING) {
          searchInfo.textContent = 'Searching…';
          searchPrevBtn.disabled = true;
          searchNextBtn.disabled = true;
          return;
        }

        const total = matchesCount?.total ?? 0;
        const current = matchesCount?.current ?? 0;
        if ((findState && state === findState.NOT_FOUND) || total === 0) {
          searchInfo.textContent = 'No results';
          searchPrevBtn.disabled = true;
          searchNextBtn.disabled = true;
          return;
        }

        searchInfo.textContent = current + ' / ' + total;
        searchPrevBtn.disabled = false;
        searchNextBtn.disabled = false;
      }

      function decodeBase64ToBytes(base64) {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
      }

      function requestPdfDataFromHost() {
        if (!vscode?.postMessage) {
          return Promise.reject(new Error('Host binary fallback is unavailable.'));
        }

        const requestId = 'pdf-' + (++dataRequestSeq);
        return new Promise((resolve, reject) => {
          const timeoutId = setTimeout(() => {
            pendingDataRequests.delete(requestId);
            reject(new Error('Timed out while reading PDF data from workspace.'));
          }, 15000);

          pendingDataRequests.set(requestId, {
            resolve: (base64) => {
              clearTimeout(timeoutId);
              try {
                resolve(decodeBase64ToBytes(base64));
              } catch (decodeError) {
                reject(decodeError);
              }
            },
            reject: (err) => {
              clearTimeout(timeoutId);
              reject(err);
            },
          });

          vscode.postMessage({ type: 'requestPdfData', requestId });
        });
      }

      async function ensureWorkerConfigured() {
        if (workerInitPromise) {
          return await workerInitPromise;
        }

        workerInitPromise = (async () => {
          try {
            const response = await fetch(workerUrl);
            if (response.ok) {
              const source = await response.text();
              if (source.length > 0) {
                const blob = new Blob([source], { type: 'text/javascript' });
                workerBlobUrl = URL.createObjectURL(blob);
                globalThis.pdfjsLib.GlobalWorkerOptions.workerSrc = workerBlobUrl;
                return;
              }
            }
          } catch {
            // Fall back to direct worker URL if fetch is blocked.
          }

          globalThis.pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
        })();

        return await workerInitPromise;
      }

      function buildDocumentParams(source) {
        const params = {
          ...source,
          disableRange: true,
          disableStream: true,
        };
        if (cMapUrl) {
          params.cMapUrl = cMapUrl;
          params.cMapPacked = true;
        }
        if (standardFontDataUrl) {
          params.standardFontDataUrl = standardFontDataUrl;
        }
        if (wasmUrl) {
          params.wasmUrl = wasmUrl;
        }
        if (iccUrl) {
          params.iccUrl = iccUrl;
        }
        return params;
      }

      function shouldTryHostBinaryFallback(error) {
        if (!vscode?.postMessage) {
          return false;
        }
        const name = error?.name ?? '';
        if (name === 'PasswordException' || name === 'InvalidPDFException') {
          return false;
        }
        return true;
      }

      async function destroyActiveDocument() {
        pendingPasswordUpdate = null;
        clearRenderGuardTimeout();

        const prevTask = loadingTask;
        loadingTask = null;
        const prevDoc = pdfDocument;
        pdfDocument = null;

        if (linkService) {
          linkService.setDocument(null);
        }
        if (pdfViewer) {
          pdfViewer.setDocument(null);
        }

        if (prevTask?.destroy) {
          await prevTask.destroy().catch(() => undefined);
        }
        if (prevDoc?.destroy) {
          await prevDoc.destroy().catch(() => undefined);
        }
      }

      function bindViewerEvents(bus) {
        bus.on('pagesinit', () => {
          const restore = pendingRestoreState;
          pendingRestoreState = null;

          const savedState = restore ?? getStoredState();
          const savedRotation = Number(savedState?.rotation);
          if (Number.isInteger(savedRotation) && savedRotation % 90 === 0 && savedRotation !== 0) {
            pdfViewer.pagesRotation = ((savedRotation % 360) + 360) % 360;
          }

          const targetScale = normalizeScaleValue(savedState?.scale);
          applyScaleSafely(targetScale);

          const savedPage = Number(savedState?.page);
          if (Number.isInteger(savedPage) && savedPage >= 1 && savedPage <= pdfViewer.pagesCount) {
            pdfViewer.currentPageNumber = savedPage;
          }

          if (restore && Number.isFinite(restore.scrollRatioY) && restore.scrollRatioY > 0) {
            requestAnimationFrame(() => {
              const targetTop = Math.round(restore.scrollRatioY * viewerContainer.scrollHeight);
              if (Number.isFinite(targetTop) && targetTop >= 0) {
                viewerContainer.scrollTop = targetTop;
              }
              if (Number.isFinite(restore.scrollLeft)) {
                viewerContainer.scrollLeft = restore.scrollLeft;
              }
            });
          }

          setViewerControlsEnabled(true);
          updateNavigationControls();
          updateZoomLevel(pdfViewer.currentScale);

          if (pdfViewer.pagesCount === 0 || viewerElement.querySelector('canvas')) {
            hideLoading();
            viewerContainer.setAttribute('aria-busy', 'false');
          } else {
            showLoading('Rendering PDF…');
            clearRenderGuardTimeout();
            renderGuardTimeout = setTimeout(() => {
              renderGuardTimeout = null;
              if (hasLoadedDocument()) {
                hideLoading();
                viewerContainer.setAttribute('aria-busy', 'false');
              }
            }, 5000);
          }

          if (restore?.searchQuery && restore.searchQuery.length > 0) {
            searchInput.value = restore.searchQuery;
            dispatchFind('', false);
          }
        });

        bus.on('pagerendered', (event) => {
          if (event?.error) {
            console.error('Unable to render PDF page', event.error);
            if (!viewerElement.querySelector('canvas')) {
              showError(event.error);
            }
            return;
          }
          hideLoading();
          viewerContainer.setAttribute('aria-busy', 'false');
        });

        bus.on('pagesloaded', (event) => {
          totalPagesSpan.textContent = String(event?.pagesCount ?? pdfViewer.pagesCount);
          updateNavigationControls();
        });

        bus.on('pagechanging', (event) => {
          updateNavigationControls();
          if (Number.isInteger(event?.pageNumber)) {
            storeState({ page: event.pageNumber });
          }
        });

        bus.on('scalechanging', (event) => {
          updateZoomLevel(event?.scale);
          if (!pendingScaleOnVisible && pdfViewer?.currentScaleValue) {
            const currentVal = String(pdfViewer.currentScaleValue);
            activeScaleMode = normalizeScaleValue(currentVal);
            storeState({ scale: activeScaleMode });
          }
        });

        bus.on('updatefindmatchescount', (event) => {
          updateFindStatus(undefined, event?.matchesCount);
        });

        bus.on('updatefindcontrolstate', (event) => {
          updateFindStatus(event?.state, event?.matchesCount);
        });
      }

      async function openPdfSource(source, generation) {
        const task = globalThis.pdfjsLib.getDocument(buildDocumentParams(source));
        loadingTask = task;

        task.onProgress = ({ loaded, total }) => {
          if (generation !== loadGeneration) {
            return;
          }
          if (total > 0) {
            const percentage = Math.min(100, Math.round((loaded / total) * 100));
            showLoading('Loading PDF… ' + percentage + '%');
          }
        };

        task.onPassword = (updatePassword, reason) => {
          if (generation !== loadGeneration) {
            return;
          }
          pendingPasswordUpdate = updatePassword;
          hideLoading();
          errorPanel.hidden = true;
          passwordPanel.hidden = false;
          passwordMessage.textContent =
            reason === globalThis.pdfjsLib.PasswordResponses.INCORRECT_PASSWORD
              ? 'Incorrect password. Please try again.'
              : 'Enter the password to open this PDF.';
          passwordInput.value = '';
          passwordInput.focus();
        };

        return await task.promise;
      }

      async function loadDocument(url, options) {
        const generation = ++loadGeneration;
        currentPdfUrl = url;

        if (options?.preserveState && hasLoadedDocument()) {
          pendingRestoreState = captureViewState();
        } else {
          pendingRestoreState = null;
        }

        try {
          await destroyActiveDocument();
          if (generation !== loadGeneration) {
            return;
          }

          viewerContainer.setAttribute('aria-busy', 'true');
          setViewerControlsEnabled(false);
          errorPanel.hidden = true;
          passwordPanel.hidden = true;
          showLoading('Loading PDF…');

          let doc = null;
          try {
            doc = await openPdfSource({ url }, generation);
          } catch (primaryError) {
            if (generation !== loadGeneration) {
              return;
            }
            if (!shouldTryHostBinaryFallback(primaryError)) {
              throw primaryError;
            }
            const bytes = await requestPdfDataFromHost();
            if (generation !== loadGeneration) {
              return;
            }
            doc = await openPdfSource({ data: bytes }, generation);
          }

          if (generation !== loadGeneration) {
            await doc?.destroy?.().catch(() => undefined);
            return;
          }

          pdfDocument = doc;
          linkService.setDocument(pdfDocument);
          pdfViewer.setDocument(pdfDocument);
          void populateOutline(pdfDocument, generation);
        } catch (error) {
          if (generation === loadGeneration) {
            console.error('Unable to load PDF', error);
            showError(error);
          }
        }
      }

      function setupResizeObserver() {
        if (typeof ResizeObserver !== 'function') {
          return;
        }

        lastContainerWidth = viewerContainer.clientWidth;
        resizeObserver = new ResizeObserver(() => {
          const width = viewerContainer.clientWidth;
          if (width <= 0) {
            return;
          }

          if (pendingScaleOnVisible && hasLoadedDocument()) {
            const pendingScale = pendingScaleOnVisible;
            pendingScaleOnVisible = null;
            lastContainerWidth = width;
            applyScaleSafely(pendingScale);
            return;
          }

          if (width === lastContainerWidth) {
            return;
          }
          lastContainerWidth = width;

          if (!hasLoadedDocument() || !RESIZE_FIT_SCALES.has(activeScaleMode)) {
            return;
          }

          if (resizeTimeout) {
            clearTimeout(resizeTimeout);
          }
          resizeTimeout = setTimeout(() => {
            resizeTimeout = null;
            if (hasLoadedDocument() && RESIZE_FIT_SCALES.has(activeScaleMode) && viewerContainer.clientWidth > 0) {
              pdfViewer.currentScaleValue = activeScaleMode;
            }
          }, 100);
        });

        resizeObserver.observe(viewerContainer);
      }

      async function initialize() {
        try {
          if (!globalThis.pdfjsLib || !globalThis.pdfjsViewer) {
            throw new Error('The bundled PDF viewer failed to initialize.');
          }

          await ensureWorkerConfigured();

          const { EventBus, LinkTarget, PDFFindController, PDFLinkService, PDFViewer } =
            globalThis.pdfjsViewer;

          eventBus = new EventBus();
          linkService = new PDFLinkService({
            eventBus,
            externalLinkTarget: LinkTarget.BLANK,
          });
          findController = new PDFFindController({
            eventBus,
            linkService,
            updateMatchesCountOnProgress: true,
          });

          pdfViewer = new PDFViewer({
            container: viewerContainer,
            viewer: viewerElement,
            eventBus,
            linkService,
            findController,
            imageResourcesPath,
            removePageBorders: true,
            annotationMode: globalThis.pdfjsLib.AnnotationMode?.ENABLE_FORMS ?? 2,
            enableAutoLinking: true,
            abortSignal: viewerAbortController.signal,
          });
          linkService.setViewer(pdfViewer);
          bindViewerEvents(eventBus);
          setupResizeObserver();

          const initialStoredState = getStoredState();
          applyDarkReadingMode(Boolean(initialStoredState?.darkReading));
          if (openSystemBtn && !vscode?.postMessage) {
            openSystemBtn.hidden = true;
          }

          vscode?.postMessage?.({ type: 'ready' });
          await loadDocument(currentPdfUrl, { preserveState: false });
        } catch (error) {
          console.error('Unable to initialize PDF viewer', error);
          showError(error);
        }
      }

      window.addEventListener('message', (event) => {
        const message = event?.data;
        if (!message || typeof message !== 'object') {
          return;
        }

        if (message.type === 'reloadPdf' && typeof message.pdfUri === 'string') {
          void loadDocument(message.pdfUri, { preserveState: true });
          return;
        }

        if (message.type === 'fileDeleted') {
          loadGeneration += 1;
          void destroyActiveDocument();
          setViewerControlsEnabled(false);
          showError(new Error('The PDF file was deleted or moved.'));
          return;
        }

        if (message.type === 'pdfData' && typeof message.requestId === 'string') {
          const pending = pendingDataRequests.get(message.requestId);
          if (pending) {
            pendingDataRequests.delete(message.requestId);
            pending.resolve(String(message.data ?? ''));
          }
          return;
        }

        if (message.type === 'pdfDataError' && typeof message.requestId === 'string') {
          const pending = pendingDataRequests.get(message.requestId);
          if (pending) {
            pendingDataRequests.delete(message.requestId);
            pending.reject(new Error(String(message.message || 'Failed to read PDF file.')));
          }
        }
      });

      viewerElement.addEventListener('click', (event) => {
        if (!vscode?.postMessage) {
          return;
        }
        const target = event.target instanceof Element ? event.target.closest('a[href]') : null;
        if (!target) {
          return;
        }
        const href = target.getAttribute('href') ?? '';
        if (/^(https?:|mailto:)/i.test(href)) {
          event.preventDefault();
          vscode.postMessage({ type: 'openExternal', url: href });
        }
      });

      prevBtn.addEventListener('click', () => {
        if (hasLoadedDocument()) {
          pdfViewer.previousPage();
        }
      });
      nextBtn.addEventListener('click', () => {
        if (hasLoadedDocument()) {
          pdfViewer.nextPage();
        }
      });
      zoomInBtn.addEventListener('click', () => {
        if (hasLoadedDocument()) {
          pdfViewer.increaseScale();
        }
      });
      zoomOutBtn.addEventListener('click', () => {
        if (hasLoadedDocument()) {
          pdfViewer.decreaseScale();
        }
      });
      fitWidthBtn.addEventListener('click', () => {
        applyScaleSafely('page-width');
      });
      fitPageBtn?.addEventListener('click', () => {
        applyScaleSafely('page-fit');
      });
      rotateBtn?.addEventListener('click', () => {
        if (!hasLoadedDocument()) {
          return;
        }
        const nextRotation = (pdfViewer.pagesRotation + 90) % 360;
        pdfViewer.pagesRotation = nextRotation;
        storeState({ rotation: nextRotation });
      });
      darkModeBtn?.addEventListener('click', () => {
        const nextDark = !viewerContainer.classList.contains('dark-reading');
        applyDarkReadingMode(nextDark);
        storeState({ darkReading: nextDark });
      });
      outlineToggleBtn?.addEventListener('click', () => {
        if (!outlineSidebar) {
          return;
        }
        setOutlineVisible(outlineSidebar.hidden);
      });
      openSystemBtn?.addEventListener('click', () => {
        vscode?.postMessage?.({ type: 'openInSystem' });
      });

      currentPageInput.addEventListener('change', () => {
        if (!hasLoadedDocument()) {
          return;
        }
        const requestedPage = Number.parseInt(currentPageInput.value, 10);
        if (
          Number.isInteger(requestedPage) &&
          requestedPage >= 1 &&
          requestedPage <= pdfViewer.pagesCount
        ) {
          pdfViewer.currentPageNumber = requestedPage;
        }
        updateNavigationControls();
      });

      searchInput.addEventListener('input', () => {
        if (searchTimeout) {
          clearTimeout(searchTimeout);
          searchTimeout = null;
        }
        if (searchInput.value.length === 0) {
          clearFind();
          return;
        }
        searchTimeout = setTimeout(() => {
          searchTimeout = null;
          dispatchFind('', false);
        }, 250);
      });

      searchInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          const hasPendingQuery = Boolean(searchTimeout) || searchInput.value !== lastDispatchedQuery;
          if (searchTimeout) {
            clearTimeout(searchTimeout);
            searchTimeout = null;
          }
          dispatchFind(hasPendingQuery ? '' : 'again', event.shiftKey);
        } else if (event.key === 'Escape') {
          searchInput.value = '';
          clearFind();
          viewerContainer.focus();
        }
      });

      searchNextBtn.addEventListener('click', () => dispatchFind('again', false));
      searchPrevBtn.addEventListener('click', () => dispatchFind('again', true));
      reloadBtn.addEventListener('click', () => reloadViewer(false));
      retryBtn.addEventListener('click', () => reloadViewer(false));

      passwordForm.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!pendingPasswordUpdate || !passwordInput.value) {
          return;
        }
        const updatePassword = pendingPasswordUpdate;
        pendingPasswordUpdate = null;
        passwordPanel.hidden = true;
        showLoading('Opening PDF…');
        updatePassword(passwordInput.value);
      });

      passwordCancel.addEventListener('click', () => {
        pendingPasswordUpdate = null;
        loadGeneration += 1;
        passwordPanel.hidden = true;
        void destroyActiveDocument();
        showError(new Error('Password entry was cancelled.'));
      });

      document.addEventListener('keydown', (event) => {
        const commandModifier = event.ctrlKey || event.metaKey;
        if (!commandModifier) {
          return;
        }
        const key = event.key.toLowerCase();
        if (key === 'f') {
          if (!hasLoadedDocument()) {
            return;
          }
          event.preventDefault();
          searchInput.focus();
          searchInput.select();
        } else if (event.key === '+' || event.key === '=') {
          if (!hasLoadedDocument()) {
            return;
          }
          event.preventDefault();
          pdfViewer.increaseScale();
        } else if (event.key === '-') {
          if (!hasLoadedDocument()) {
            return;
          }
          event.preventDefault();
          pdfViewer.decreaseScale();
        } else if (event.key === '0') {
          if (!hasLoadedDocument()) {
            return;
          }
          event.preventDefault();
          applyScaleSafely('page-width');
        }
      });

      viewerContainer.addEventListener(
        'wheel',
        (event) => {
          if ((!event.ctrlKey && !event.metaKey) || !hasLoadedDocument()) {
            return;
          }
          event.preventDefault();
          if (event.deltaY < 0) {
            pdfViewer.increaseScale({ origin: [event.clientX, event.clientY] });
          } else if (event.deltaY > 0) {
            pdfViewer.decreaseScale({ origin: [event.clientX, event.clientY] });
          }
        },
        { passive: false }
      );

      window.addEventListener('beforeunload', () => {
        loadGeneration += 1;
        viewerAbortController.abort();
        resizeObserver?.disconnect();
        clearRenderGuardTimeout();
        if (searchTimeout) {
          clearTimeout(searchTimeout);
        }
        if (resizeTimeout) {
          clearTimeout(resizeTimeout);
        }
        if (workerBlobUrl) {
          URL.revokeObjectURL(workerBlobUrl);
          workerBlobUrl = null;
        }
        void destroyActiveDocument();
      });

      void initialize();
    })();
  `;
}
