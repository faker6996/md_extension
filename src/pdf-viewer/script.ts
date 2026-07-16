function serializeForInlineScript(value: string): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildPdfViewerScript(
  pdfUri: string,
  pdfWorkerUri: string,
  pdfImagesUri: string
): string {
  return `
    (() => {
      'use strict';

      const pdfUrl = ${serializeForInlineScript(pdfUri)};
      const workerUrl = ${serializeForInlineScript(pdfWorkerUri)};
      const imageResourcesPath = ${serializeForInlineScript(pdfImagesUri)};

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
      const searchInput = document.getElementById('searchInput');
      const searchPrevBtn = document.getElementById('searchPrev');
      const searchNextBtn = document.getElementById('searchNext');
      const searchInfo = document.getElementById('searchInfo');
      const reloadBtn = document.getElementById('reloadBtn');
      const retryBtn = document.getElementById('retryBtn');

      const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;
      const viewerAbortController = new AbortController();
      let pdfDocument = null;
      let pdfViewer = null;
      let loadingTask = null;
      let pendingPasswordUpdate = null;
      let searchTimeout = null;
      let loadCancelled = false;

      function getStoredState() {
        return vscode?.getState?.() ?? {};
      }

      function storeState(update) {
        if (!vscode?.setState) {
          return;
        }
        vscode.setState({ ...getStoredState(), ...update });
      }

      function showLoading(message) {
        loadingText.textContent = message;
        loading.hidden = false;
        errorPanel.hidden = true;
      }

      function hideLoading() {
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
        searchInput.disabled = !enabled;
        updateNavigationControls();
      }

      function updateNavigationControls() {
        const pageCount = pdfViewer?.pagesCount ?? 0;
        const currentPage = pdfViewer?.currentPageNumber ?? 1;
        currentPageInput.value = String(currentPage);
        currentPageInput.max = String(Math.max(pageCount, 1));
        totalPagesSpan.textContent = pageCount ? String(pageCount) : '–';
        prevBtn.disabled = !pageCount || currentPage <= 1;
        nextBtn.disabled = !pageCount || currentPage >= pageCount;
      }

      function updateZoomLevel(scale) {
        const normalizedScale = Number.isFinite(scale) ? scale : pdfViewer?.currentScale;
        if (Number.isFinite(normalizedScale)) {
          zoomLevelSpan.textContent = Math.round(normalizedScale * 100) + '%';
        }
      }

      function reloadViewer() {
        if (vscode?.postMessage) {
          vscode.postMessage({ type: 'reload' });
          return;
        }
        window.location.reload();
      }

      function clearFind() {
        if (searchTimeout) {
          clearTimeout(searchTimeout);
          searchTimeout = null;
        }
        if (pdfViewer?.findController) {
          pdfViewer.eventBus.dispatch('findbarclose', { source: pdfViewer.findController });
        }
        searchInfo.textContent = '';
        searchPrevBtn.disabled = true;
        searchNextBtn.disabled = true;
      }

      function dispatchFind(type, findPrevious) {
        const query = searchInput.value;
        if (!pdfViewer?.findController || query.length === 0) {
          clearFind();
          return;
        }

        pdfViewer.eventBus.dispatch('find', {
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

      function bindViewerEvents(eventBus) {
        eventBus.on('pagesinit', () => {
          const savedState = getStoredState();
          const savedScale = savedState?.scale;
          pdfViewer.currentScaleValue =
            typeof savedScale === 'string' && savedScale.length > 0 ? savedScale : 'page-width';

          const savedPage = Number(savedState?.page);
          if (Number.isInteger(savedPage) && savedPage >= 1 && savedPage <= pdfViewer.pagesCount) {
            pdfViewer.currentPageNumber = savedPage;
          }

          setViewerControlsEnabled(true);
          updateNavigationControls();
          updateZoomLevel(pdfViewer.currentScale);
          showLoading('Rendering PDF…');
        });

        eventBus.on('pagerendered', (event) => {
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

        eventBus.on('pagesloaded', (event) => {
          totalPagesSpan.textContent = String(event?.pagesCount ?? pdfViewer.pagesCount);
          updateNavigationControls();
        });

        eventBus.on('pagechanging', (event) => {
          updateNavigationControls();
          storeState({ page: event.pageNumber });
        });

        eventBus.on('scalechanging', (event) => {
          updateZoomLevel(event.scale);
          storeState({ scale: pdfViewer.currentScaleValue });
        });

        eventBus.on('updatefindmatchescount', (event) => {
          updateFindStatus(undefined, event?.matchesCount);
        });

        eventBus.on('updatefindcontrolstate', (event) => {
          updateFindStatus(event?.state, event?.matchesCount);
        });
      }

      async function initialize() {
        try {
          if (!globalThis.pdfjsLib || !globalThis.pdfjsViewer) {
            throw new Error('The bundled PDF viewer failed to initialize.');
          }

          const { EventBus, LinkTarget, PDFFindController, PDFLinkService, PDFViewer } =
            globalThis.pdfjsViewer;
          globalThis.pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

          const eventBus = new EventBus();
          const linkService = new PDFLinkService({
            eventBus,
            externalLinkTarget: LinkTarget.BLANK,
          });
          const findController = new PDFFindController({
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
            annotationMode: globalThis.pdfjsLib.AnnotationMode?.ENABLE ?? 1,
            enableAutoLinking: true,
            abortSignal: viewerAbortController.signal,
          });
          linkService.setViewer(pdfViewer);
          bindViewerEvents(eventBus);

          viewerContainer.setAttribute('aria-busy', 'true');
          setViewerControlsEnabled(false);
          showLoading('Loading PDF…');

          loadingTask = globalThis.pdfjsLib.getDocument({ url: pdfUrl });
          loadingTask.onProgress = ({ loaded, total }) => {
            if (total > 0) {
              const percentage = Math.min(100, Math.round((loaded / total) * 100));
              showLoading('Loading PDF… ' + percentage + '%');
            }
          };
          loadingTask.onPassword = (updatePassword, reason) => {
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

          pdfDocument = await loadingTask.promise;
          if (loadCancelled) {
            return;
          }
          linkService.setDocument(pdfDocument);
          pdfViewer.setDocument(pdfDocument);
        } catch (error) {
          if (!loadCancelled) {
            console.error('Unable to load PDF', error);
            showError(error);
          }
        }
      }

      prevBtn.addEventListener('click', () => pdfViewer?.previousPage());
      nextBtn.addEventListener('click', () => pdfViewer?.nextPage());
      zoomInBtn.addEventListener('click', () => pdfViewer?.increaseScale());
      zoomOutBtn.addEventListener('click', () => pdfViewer?.decreaseScale());
      fitWidthBtn.addEventListener('click', () => {
        if (pdfViewer) {
          pdfViewer.currentScaleValue = 'page-width';
        }
      });

      currentPageInput.addEventListener('change', () => {
        if (!pdfViewer) {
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
        }
        if (searchInput.value.length === 0) {
          clearFind();
          return;
        }
        searchTimeout = setTimeout(() => {
          searchTimeout = null;
          dispatchFind(null, false);
        }, 250);
      });

      searchInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          dispatchFind('again', event.shiftKey);
        } else if (event.key === 'Escape') {
          searchInput.value = '';
          clearFind();
          viewerContainer.focus();
        }
      });

      searchNextBtn.addEventListener('click', () => dispatchFind('again', false));
      searchPrevBtn.addEventListener('click', () => dispatchFind('again', true));
      reloadBtn.addEventListener('click', reloadViewer);
      retryBtn.addEventListener('click', reloadViewer);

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
        loadCancelled = true;
        passwordPanel.hidden = true;
        const destroyPromise = loadingTask?.destroy?.();
        destroyPromise?.catch?.(() => undefined);
        showError(new Error('Password entry was cancelled.'));
      });

      document.addEventListener('keydown', (event) => {
        const commandModifier = event.ctrlKey || event.metaKey;
        if (!commandModifier) {
          return;
        }
        if (event.key.toLowerCase() === 'f') {
          event.preventDefault();
          searchInput.focus();
          searchInput.select();
        } else if (event.key === '+' || event.key === '=') {
          event.preventDefault();
          pdfViewer?.increaseScale();
        } else if (event.key === '-') {
          event.preventDefault();
          pdfViewer?.decreaseScale();
        } else if (event.key === '0') {
          event.preventDefault();
          if (pdfViewer) {
            pdfViewer.currentScaleValue = 'page-width';
          }
        }
      });

      viewerContainer.addEventListener(
        'wheel',
        (event) => {
          if ((!event.ctrlKey && !event.metaKey) || !pdfViewer) {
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
        viewerAbortController.abort();
        if (searchTimeout) {
          clearTimeout(searchTimeout);
        }
        const destroyPromise = loadingTask?.destroy?.();
        destroyPromise?.catch?.(() => undefined);
      });

      void initialize();
    })();
  `;
}
