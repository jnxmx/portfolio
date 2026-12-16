document.addEventListener('DOMContentLoaded', () => {
    const container = document.querySelector('.container');
    const galleryImages = document.querySelectorAll('.gallery img, .workshop-media img');

    // Center detection logic (vertical galleries + horizontal workshop carousels)
    function updateCenteredImage() {
        const viewportCenter = window.innerHeight / 2;

        // Vertical gallery images (.gallery img)
        const verticalImages = document.querySelectorAll('.gallery img');
        let minDistance = Infinity;
        let closestImg = null;

        verticalImages.forEach(img => {
            const rect = img.getBoundingClientRect();
            if (rect.top < window.innerHeight && rect.bottom > 0) {
                const imgCenter = rect.top + rect.height / 2;
                const distance = Math.abs(viewportCenter - imgCenter);

                if (distance < minDistance) {
                    minDistance = distance;
                    closestImg = img;
                }
            }
        });

        verticalImages.forEach(img => {
            img.classList.toggle('centered', img === closestImg);
        });
    }

    const pages = document.querySelectorAll('.page');
    const navLinks = document.querySelectorAll('a[href^="#"]');

    // Initial load: activate target page first so visible carousels can measure layout
    const initialHash = window.location.hash || '#home';
    const initialPage = document.querySelector(initialHash);
    if (initialPage) {
        pages.forEach(page => page.classList.remove('active'));
        initialPage.classList.add('active');
    }

    // Workshop horizontal carousels (infinite loop when multiple slides)
    const carouselControllers = [];

    document.querySelectorAll('.workshop-carousel-viewport').forEach(viewport => {
        const carousel = viewport.querySelector('.workshop-carousel');
        const originalSlides = Array.from(viewport.querySelectorAll('.workshop-slide'));
        const prevBtn = viewport.querySelector('.carousel-prev');
        const nextBtn = viewport.querySelector('.carousel-next');

        if (!carousel || originalSlides.length === 0) return;

        const slideCount = originalSlides.length;
        const isLooping = slideCount > 1;

        if (!isLooping) {
            originalSlides[0].classList.add('is-active');
            viewport.style.setProperty('--left-fade', '0');
            viewport.style.setProperty('--right-fade', '0');
            if (prevBtn) prevBtn.disabled = true;
            if (nextBtn) nextBtn.disabled = true;
            return;
        }

        viewport.classList.add('is-looping');
        const copiesPerSide = slideCount <= 2 ? 2 : 1;
        const midStartIndex = copiesPerSide * slideCount;

        originalSlides.forEach((slide, idx) => {
            slide.dataset.slideIdx = String(idx);
        });

        function buildCloneFragment(repeatCount) {
            const frag = document.createDocumentFragment();
            for (let c = 0; c < repeatCount; c++) {
                originalSlides.forEach((slide, idx) => {
                    const clone = slide.cloneNode(true);
                    clone.classList.add('is-clone');
                    clone.setAttribute('aria-hidden', 'true');
                    clone.dataset.slideIdx = String(idx);
                    frag.appendChild(clone);
                });
            }
            return frag;
        }

        carousel.insertBefore(buildCloneFragment(copiesPerSide), carousel.firstChild);
        carousel.appendChild(buildCloneFragment(copiesPerSide));

        // Mark native interactive videos and ensure cloned muted GIF-style videos keep muted property and autoplay cleanly
        carousel.querySelectorAll('video').forEach(v => {
            if (v.hasAttribute('data-loop-gif')) {
                v.muted = true;
                v.loop = true;
                v.play().catch(() => {});
            } else if (v.hasAttribute('controls')) {
                v.dataset.nativeControls = '1';
            }
        });

        const slides = Array.from(carousel.querySelectorAll('.workshop-slide'));
        let activeIndex = midStartIndex;
        let pendingTargetIndex = null;
        let hasUserInteracted = false;
        let isProgrammaticWrap = false;
        let settleTimer = null;

        function isMobileCentered() {
            return window.innerWidth <= 768;
        }

        function getScrollPadLeft() {
            const cs = getComputedStyle(carousel);
            return parseFloat(cs.scrollPaddingLeft) || parseFloat(cs.paddingLeft) || 0;
        }

        function getSlideScrollLeft(slide) {
            if (isMobileCentered()) {
                return slide.offsetLeft - carousel.offsetLeft - (carousel.clientWidth - slide.offsetWidth) / 2;
            }
            return slide.offsetLeft - carousel.offsetLeft - getScrollPadLeft();
        }

        function getCycleWidth() {
            const firstMid = slides[midStartIndex];
            const firstNext = slides[midStartIndex + slideCount];
            if (!firstMid || !firstNext) return 0;
            return firstNext.offsetLeft - firstMid.offsetLeft;
        }

        function syncActiveSlide(virtualIdx) {
            activeIndex = virtualIdx;
            const mobileControlsOnly = isMobileCentered();
            slides.forEach((slide, idx) => {
                const isActive = idx === activeIndex;
                slide.classList.toggle('is-active', isActive);
                slide.querySelectorAll('video[data-native-controls]').forEach(v => {
                    v.controls = mobileControlsOnly ? isActive : true;
                });
            });
        }

        function transferCloneVideoState(fromSlide, toSlide) {
            const fromVideo = fromSlide && fromSlide.querySelector('video');
            const toVideo = toSlide && toSlide.querySelector('video');
            if (!fromVideo || !toVideo || fromVideo === toVideo) return;
            if (!fromVideo.paused || fromVideo.currentTime > 0) {
                const wasPlaying = !fromVideo.paused;
                try {
                    toVideo.currentTime = fromVideo.currentTime;
                } catch (err) {
                    // Metadata not loaded yet on target video
                }
                fromVideo.pause();
                if (wasPlaying) {
                    toVideo.play().catch(() => {});
                }
            }
        }

        function jumpInstant(targetScrollLeft, targetVirtualIdx) {
            isProgrammaticWrap = true;
            carousel.classList.add('is-wrapping');
            syncActiveSlide(targetVirtualIdx);
            carousel.scrollTo({ left: targetScrollLeft, behavior: 'instant' });
            void carousel.offsetWidth;
            requestAnimationFrame(() => {
                carousel.classList.remove('is-wrapping');
                isProgrammaticWrap = false;
            });
        }

        function normalizeToMiddleCopy() {
            const logicalIdx = ((activeIndex % slideCount) + slideCount) % slideCount;
            const targetVirtualIdx = midStartIndex + logicalIdx;
            if (targetVirtualIdx === activeIndex) return;

            const cycleWidth = getCycleWidth();
            if (cycleWidth <= 0) return;

            const copyDelta = (targetVirtualIdx - activeIndex) / slideCount;
            transferCloneVideoState(slides[activeIndex], slides[targetVirtualIdx]);
            jumpInstant(carousel.scrollLeft + copyDelta * cycleWidth, targetVirtualIdx);
        }

        function wrapBoundaryIfNeeded() {
            const cycleWidth = getCycleWidth();
            if (cycleWidth <= 0) return false;

            const minBound = getSlideScrollLeft(slides[1]);
            const maxBound = getSlideScrollLeft(slides[slides.length - 2]);

            if (carousel.scrollLeft < minBound) {
                const nextVirtualIdx = activeIndex + slideCount;
                transferCloneVideoState(slides[activeIndex], slides[nextVirtualIdx]);
                jumpInstant(carousel.scrollLeft + cycleWidth, nextVirtualIdx);
                return true;
            }
            if (carousel.scrollLeft > maxBound) {
                const nextVirtualIdx = activeIndex - slideCount;
                transferCloneVideoState(slides[activeIndex], slides[nextVirtualIdx]);
                jumpInstant(carousel.scrollLeft - cycleWidth, nextVirtualIdx);
                return true;
            }
            return false;
        }

        function updateCarouselState() {
            if (slides[midStartIndex].offsetParent === null) return;

            const centered = isMobileCentered();
            const carouselRect = carousel.getBoundingClientRect();
            const anchor = centered
                ? carouselRect.left + carousel.clientWidth / 2
                : carouselRect.left + getScrollPadLeft();
            let closestIdx = activeIndex;
            let minDiff = Infinity;

            slides.forEach((slide, idx) => {
                const rect = slide.getBoundingClientRect();
                const slideAnchor = centered ? rect.left + rect.width / 2 : rect.left;
                const diff = Math.abs(slideAnchor - anchor);
                if (diff < minDiff) {
                    minDiff = diff;
                    closestIdx = idx;
                }
            });

            syncActiveSlide(closestIdx);

            viewport.style.setProperty('--left-fade', '1');
            viewport.style.setProperty('--right-fade', '1');
            viewport.classList.add('can-scroll-left', 'can-scroll-right');
            if (prevBtn) prevBtn.disabled = false;
            if (nextBtn) nextBtn.disabled = false;
        }

        function alignToCurrentSlide() {
            if (slides[midStartIndex].offsetParent === null) return;
            const logicalIdx = ((activeIndex % slideCount) + slideCount) % slideCount;
            const targetIdx = hasUserInteracted ? midStartIndex + logicalIdx : midStartIndex;
            const targetSlide = slides[targetIdx];
            if (!targetSlide) return;
            jumpInstant(getSlideScrollLeft(targetSlide), targetIdx);
            updateCarouselState();
        }

        function stepSlide(delta) {
            hasUserInteracted = true;
            clearTimeout(settleTimer);

            let baseIdx = pendingTargetIndex !== null ? pendingTargetIndex : activeIndex;
            if (baseIdx + delta <= 1 || baseIdx + delta >= slides.length - 2) {
                normalizeToMiddleCopy();
                baseIdx = activeIndex;
            }

            const targetIdx = baseIdx + delta;
            const targetSlide = slides[targetIdx];
            if (!targetSlide) return;

            pendingTargetIndex = targetIdx;
            carousel.scrollTo({
                left: getSlideScrollLeft(targetSlide),
                behavior: 'smooth'
            });
        }

        if (prevBtn) {
            prevBtn.addEventListener('click', () => stepSlide(-1));
        }
        if (nextBtn) {
            nextBtn.addEventListener('click', () => stepSlide(1));
        }

        carousel.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowLeft') {
                e.preventDefault();
                stepSlide(-1);
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                stepSlide(1);
            }
        });

        carousel.addEventListener('pointerdown', () => {
            hasUserInteracted = true;
        }, { passive: true });

        carousel.addEventListener('touchstart', () => {
            hasUserInteracted = true;
        }, { passive: true });

        carousel.addEventListener('wheel', () => {
            hasUserInteracted = true;
        }, { passive: true });

        function handleSettle() {
            pendingTargetIndex = null;
            normalizeToMiddleCopy();
            updateCarouselState();
        }

        carousel.addEventListener('scroll', () => {
            if (!isProgrammaticWrap) {
                wrapBoundaryIfNeeded();
            }
            updateCarouselState();
            updateCenteredImage();
            clearTimeout(settleTimer);
            settleTimer = setTimeout(handleSettle, 180);
        }, { passive: true });

        carousel.addEventListener('scrollend', () => {
            clearTimeout(settleTimer);
            handleSettle();
        }, { passive: true });

        carousel.querySelectorAll('img').forEach(img => {
            if (!img.complete) {
                img.addEventListener('load', () => {
                    if (!hasUserInteracted) alignToCurrentSlide();
                    else updateCarouselState();
                }, { once: true });
            }
        });

        window.addEventListener('resize', alignToCurrentSlide, { passive: true });

        carouselControllers.push({
            viewport,
            activate: () => {
                if (!hasUserInteracted) alignToCurrentSlide();
                else updateCarouselState();
                viewport.querySelectorAll('video[data-loop-gif]').forEach(v => {
                    v.muted = true;
                    v.play().catch(() => {});
                });
            }
        });

        alignToCurrentSlide();
        requestAnimationFrame(alignToCurrentSlide);
    });

    // Attach scroll and resize listeners for center detection
    const exhibitionsNavLink = document.querySelector('.top-menu a[href="#exhibitions"]');
    const motionSection = document.getElementById('motion');

    function alignMotionHeading() {
        if (!motionSection || !exhibitionsNavLink) return;
        const left = exhibitionsNavLink.getBoundingClientRect().left;
        if (left > 0) {
            motionSection.style.setProperty('--exhibitions-left', `${left}px`);
        }
    }

    alignMotionHeading();
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(alignMotionHeading);
    }

    window.addEventListener('scroll', updateCenteredImage, { passive: true });
    window.addEventListener('resize', () => {
        updateCenteredImage();
        alignMotionHeading();
    }, { passive: true });
    setTimeout(updateCenteredImage, 100);

    function pauseAllMedia() {
        document.querySelectorAll('video').forEach(v => {
            if (!v.paused) v.pause();
        });
        document.querySelectorAll('iframe[src*="player.vimeo.com"]').forEach(iframe => {
            if (iframe.contentWindow) {
                iframe.contentWindow.postMessage(JSON.stringify({ method: 'pause' }), '*');
            }
        });
    }

    // Stop any playing videos/embeds and close any lightbox when leaving section
    function switchPage(targetId) {
        const targetPage = document.querySelector(targetId);
        if (!targetPage) return;

        pauseAllMedia();
        closeLightbox();

        // Reset all images to B&W before transition
        galleryImages.forEach(img => img.classList.remove('centered'));

        // Start transition
        container.classList.add('transitioning');

        // Wait for blur-out
        setTimeout(() => {
            // Switch active class
            pages.forEach(page => page.classList.remove('active'));
            targetPage.classList.add('active');

            // Reset scroll
            window.scrollTo(0, 0);

            // Ensure any newly visible workshop carousels initialize their loop position
            carouselControllers.forEach(controller => {
                if (targetPage.contains(controller.viewport)) {
                    controller.activate();
                }
            });

            alignMotionHeading();

            // End transition
            container.classList.remove('transitioning');
            
            // Start the color bloom right after the new page is revealed
            setTimeout(updateCenteredImage, 100);
        }, 600);
    }

    // Cinematic Video Logic
    const exitCinematic = (video) => {
        console.log('Exiting cinematic mode');
        document.documentElement.classList.remove('locked');
        document.body.classList.remove('locked', 'cinematic-mode');
        if (video) video.classList.remove('video-playing');
        else {
            document.querySelectorAll('video.video-playing').forEach(v => v.classList.remove('video-playing'));
        }
    };

    let lastPlayTime = 0;

    document.addEventListener('play', (e) => {
        if (e.target.tagName === 'VIDEO') {
            const video = e.target;
            if (video.hasAttribute('data-loop-gif')) return;

            // Pause other interactive videos (leave background silent loops untouched)
            document.querySelectorAll('video').forEach(v => {
                if (v !== video && !v.hasAttribute('data-loop-gif')) v.pause();
            });

            // Carousel videos play inline within their frame
            if (video.closest('.workshop-carousel')) return;

            lastPlayTime = Date.now();
            console.log('Video play detected:', video.src);

            // Lock scroll and enter cinematic mode
            document.documentElement.classList.add('locked');
            document.body.classList.add('locked', 'cinematic-mode');
            video.classList.add('video-playing');

            // Push a history state so back button can exit cinematic mode
            history.pushState({ isCinematic: true }, '');

            // Center video
            setTimeout(() => {
                video.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 100);
        }
    }, true);

    let isExitingCinematic = false;

    document.addEventListener('pause', (e) => {
        if (e.target.tagName === 'VIDEO') {
            if (e.target.closest('.workshop-carousel')) return;
            exitCinematic(e.target);
            // If we paused manually and the history state is still there, pop it
            if (history.state && history.state.isCinematic) {
                isExitingCinematic = true;
                history.back();
                // Reset flag after a short delay
                setTimeout(() => { isExitingCinematic = false; }, 100);
            }
        }
    }, true);

    document.addEventListener('ended', (e) => {
        if (e.target.tagName === 'VIDEO') {
            if (e.target.closest('.workshop-carousel')) return;
            exitCinematic(e.target);
        }
    }, true);

    // Handle any click/tap in cinematic mode to pause and exit
    document.addEventListener('click', (e) => {
        // Prevent immediate pause if the click was the one that started the video
        if (Date.now() - lastPlayTime < 300) return;

        if (document.body.classList.contains('cinematic-mode')) {
            const playingVideo = document.querySelector('video.video-playing');
            if (playingVideo) {
                playingVideo.pause();
            }
        }
    });

    navLinks.forEach(link => {
        link.addEventListener('click', (e) => {
            const targetId = link.getAttribute('href');
            if (targetId.startsWith('#')) {
                e.preventDefault();
                switchPage(targetId);
                // Update URL hash without jumping
                history.pushState(null, null, targetId);
            }
        });
    });

    // Handle back/forward buttons
    window.addEventListener('popstate', (e) => {
        if (isExitingCinematic) return; // Prevent page reload/scroll when just popping cinematic history

        // If we were in cinematic mode and the user hit 'back'
        const playingVideo = document.querySelector('video.video-playing');
        if (playingVideo && document.body.classList.contains('cinematic-mode')) {
            playingVideo.pause();
            return; // Stay on the current section
        }

        const hash = window.location.hash || '#home';
        switchPage(hash);
    });

    // Exhibitions fullscreen photo lightbox (posters excluded)
    const lightbox = document.getElementById('lightbox');
    const lightboxImg = lightbox ? lightbox.querySelector('.lightbox-image') : null;
    const lightboxClose = lightbox ? lightbox.querySelector('.lightbox-close') : null;
    const lightboxPrev = lightbox ? lightbox.querySelector('.lightbox-prev') : null;
    const lightboxNext = lightbox ? lightbox.querySelector('.lightbox-next') : null;
    let lightboxItems = [];
    let lightboxIndex = 0;

    function renderLightbox() {
        const item = lightboxItems[lightboxIndex];
        if (!item || !lightboxImg) return;
        lightboxImg.src = item.getAttribute('src');
        lightboxImg.alt = item.getAttribute('alt') || '';
        const single = lightboxItems.length <= 1;
        if (lightboxPrev) lightboxPrev.hidden = single;
        if (lightboxNext) lightboxNext.hidden = single;
    }

    function stepLightbox(delta) {
        if (lightboxItems.length <= 1) return;
        lightboxIndex = (lightboxIndex + delta + lightboxItems.length) % lightboxItems.length;
        renderLightbox();
    }

    function openLightbox(img) {
        if (!lightbox) return;
        const band = img.closest('.workshop-band');
        if (!band) return;
        lightboxItems = Array.from(band.querySelectorAll('.workshop-slide:not(.is-clone):not(.is-poster) img'));
        if (lightboxItems.length === 0) return;
        const targetSrc = img.getAttribute('src');
        const idx = lightboxItems.findIndex(item => item.getAttribute('src') === targetSrc);
        lightboxIndex = idx >= 0 ? idx : 0;
        renderLightbox();
        lightbox.classList.add('is-open');
        lightbox.setAttribute('aria-hidden', 'false');
        document.documentElement.classList.add('locked');
        document.body.classList.add('locked');
    }

    function closeLightbox() {
        if (!lightbox || !lightbox.classList.contains('is-open')) return;
        lightbox.classList.remove('is-open');
        lightbox.setAttribute('aria-hidden', 'true');
        if (!document.body.classList.contains('cinematic-mode')) {
            document.documentElement.classList.remove('locked');
            document.body.classList.remove('locked');
        }
    }

    const exhibitionsSection = document.getElementById('exhibitions');
    if (exhibitionsSection) {
        exhibitionsSection.addEventListener('click', (e) => {
            const img = e.target.closest('.workshop-slide:not(.is-poster) img');
            if (!img) return;
            openLightbox(img);
        });
    }

    if (lightbox) {
        lightbox.addEventListener('click', (e) => {
            if (e.target === lightbox || e.target === lightboxImg) {
                closeLightbox();
            }
        });
    }

    if (lightboxClose) {
        lightboxClose.addEventListener('click', closeLightbox);
    }

    if (lightboxPrev) {
        lightboxPrev.addEventListener('click', (e) => {
            e.stopPropagation();
            stepLightbox(-1);
        });
    }

    if (lightboxNext) {
        lightboxNext.addEventListener('click', (e) => {
            e.stopPropagation();
            stepLightbox(1);
        });
    }

    document.addEventListener('keydown', (e) => {
        if (!lightbox || !lightbox.classList.contains('is-open')) return;
        if (e.key === 'Escape') {
            closeLightbox();
        } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            stepLightbox(-1);
        } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            stepLightbox(1);
        }
    });

    // Email bot protection
    const emailLink = document.querySelector('.email-link');
    if (emailLink) {
        const user = emailLink.getAttribute('data-user');
        const domain = emailLink.getAttribute('data-domain');
        const email = `${user}@${domain}`;
        emailLink.textContent = email;
        emailLink.setAttribute('href', `mailto:${email}`);
    }
});
