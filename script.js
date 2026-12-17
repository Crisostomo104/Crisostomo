document.addEventListener('DOMContentLoaded', () => {
    const root = document.documentElement;
    const yearButtons = document.getElementById('activityYears');
    if (yearButtons) {
        const panel = document.getElementById('activityPanel');
        let chart = panel.querySelector('img');
        const totalLabel = document.getElementById('activityTotal');
        const note = document.getElementById('activityNote');
        const retryButton = document.getElementById('activityRetry');
        const legend = document.getElementById('activitySwatches');
        const currentYear = new Date().getUTCFullYear();
        const numberFormat = new Intl.NumberFormat('en-US');
        let request;
        let activeYear;
        let pendingYear;
        let retryYear;
        let chartUrl;

        const setYears = (years, selectedYear) => {
            const existing = new Map([...yearButtons.children].map(button => [Number(button.value), button]));
            const buttons = years.map(year => {
                const button = existing.get(year) ?? document.createElement('button');
                button.type = 'button';
                button.value = year;
                button.textContent = year;
                button.setAttribute('aria-pressed', String(year === selectedYear));
                return button;
            });
            if (buttons.length === existing.size && buttons.every((button, index) => button === yearButtons.children[index])) return;

            const focused = yearButtons.contains(document.activeElement) ? document.activeElement : null;
            yearButtons.replaceChildren(...buttons);
            if (focused) {
                const target = buttons.includes(focused) ? focused : buttons.find(button => Number(button.value) === selectedYear);
                target?.focus({ preventScroll: true });
            }
        };

        const getActivity = async (year, signal) => {
            const options = { signal, cache: 'no-store' };
            if (location.protocol !== 'file:') {
                const response = await fetch(`api/contributions?year=${year}`, options);
                if (response.ok) return response.json();
                if (response.status !== 404 && response.status !== 405) {
                    throw new Error(`Contribution service returned HTTP ${response.status}.`);
                }
            }

            const { days, years } = await contributionCalendar.fetchPublicCalendar(options);
            const { from, to } = contributionCalendar.yearRange(year, new Date());
            return {
                ...contributionCalendar.renderCalendar(days, from, to, year),
                year,
                years: contributionCalendar.calendarYears(years, year, currentYear),
                palette: contributionCalendar.palette,
                authenticated: false,
            };
        };

        const showActivityFailure = (year, message) => {
            retryYear = year;
            if (activeYear === undefined) totalLabel.textContent = `Contributions in ${year}`;
            note.hidden = false;
            note.textContent = activeYear === undefined ? message : `${message} Showing previously loaded activity.`;
            retryButton.hidden = false;
        };

        const loadActivity = async year => {
            if (year === pendingYear || (pendingYear === undefined && year === activeYear && retryYear === undefined)) return;
            request?.abort();
            if (!navigator.onLine) {
                pendingYear = undefined;
                panel.removeAttribute('aria-busy');
                showActivityFailure(year, 'You’re offline. Connect to the internet to refresh activity.');
                return;
            }
            const controller = new AbortController();
            request = controller;
            pendingYear = year;
            panel.setAttribute('aria-busy', 'true');
            chart.classList.remove('activity-chart-enter');
            if (activeYear === undefined) totalLabel.textContent = `Loading contributions for ${year}…`;
            if (activeYear !== undefined || retryYear !== undefined) {
                note.hidden = false;
                note.textContent = activeYear === undefined
                    ? `Checking activity for ${year}…`
                    : `Checking activity for ${year}… Showing previously loaded activity.`;
            }
            let nextUrl;

            try {
                const { svg, total, years, palette, year: responseYear, authenticated } =
                    await withRecoveryTimeout(signal => getActivity(year, signal), controller.signal);
                if (controller.signal.aborted) return;
                if (responseYear !== year || !Number.isSafeInteger(total) || total < 0 ||
                    !Array.isArray(years) || !years.includes(year) ||
                    !years.every(value => Number.isInteger(value) && value >= 2008 && value <= currentYear) ||
                    !Array.isArray(palette) || palette.length !== 5 || !palette.every(color => /^#[\da-f]{6}$/i.test(color)) ||
                    typeof authenticated !== 'boolean' || typeof svg !== 'string' || !svg.startsWith('<svg')) {
                    throw new Error('Contribution service returned invalid activity data.');
                }

                const label = `${numberFormat.format(total)} contribution${total === 1 ? '' : 's'} in ${year}`;
                const nextChart = chart.cloneNode(false);
                nextUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
                nextChart.src = nextUrl;
                nextChart.alt = `${label}, grouped by day and week`;
                await nextChart.decode();
                if (controller.signal.aborted) return;

                if (activeYear !== undefined) nextChart.classList.add('activity-chart-enter');
                chart.replaceWith(nextChart);
                chart = nextChart;
                if (chartUrl) URL.revokeObjectURL(chartUrl);
                chartUrl = nextUrl;
                nextUrl = undefined;
                activeYear = year;
                totalLabel.textContent = label;
                legend.replaceChildren(...palette.map(color => {
                    const swatch = document.createElement('span');
                    swatch.className = 'activity-swatch';
                    swatch.style.backgroundColor = color;
                    return swatch;
                }));
                setYears(years, year);
                retryYear = undefined;
                if (document.activeElement === retryButton) {
                    yearButtons.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
                }
                retryButton.hidden = true;
                note.textContent = authenticated
                    ? 'GitHub activity can include private contribution counts.'
                    : 'Showing the activity visible on the GitHub profile.';
                note.hidden = false;
                panel.hidden = false;
                chart.parentElement.scrollLeft = 0;
            } catch (error) {
                if (controller.signal.aborted) return;
                console.error('Unable to load GitHub activity:', error);
                const message = error.name === 'TimeoutError' ? 'Activity took too long to load.'
                    : error instanceof TypeError ? 'Couldn’t reach the activity service.'
                    : 'Activity is temporarily unavailable.';
                showActivityFailure(year, message);
            } finally {
                if (nextUrl) URL.revokeObjectURL(nextUrl);
                if (!controller.signal.aborted) {
                    pendingYear = undefined;
                    panel.removeAttribute('aria-busy');
                }
            }
        };

        document.getElementById('activityToolbar').hidden = false;
        setYears([currentYear], currentYear);
        yearButtons.addEventListener('click', event => {
            const button = event.target.closest('button');
            if (button) loadActivity(Number(button.value));
        });
        retryButton.addEventListener('click', () => {
            if (retryYear !== undefined) loadActivity(retryYear);
        });
        window.addEventListener('offline', () => {
            const year = pendingYear ?? retryYear ?? activeYear ?? currentYear;
            request?.abort();
            pendingYear = undefined;
            panel.removeAttribute('aria-busy');
            showActivityFailure(year, 'You’re offline. Connect to the internet to refresh activity.');
        });
        window.addEventListener('online', () => {
            if (retryYear !== undefined) loadActivity(retryYear);
        });
        loadActivity(currentYear);
    }

    const themeToggle = document.getElementById('themeToggle');
    const themeLabel = themeToggle ? themeToggle.querySelector('.theme-text') : null;
    const themeStorageKey = 'portfolio-theme';

    const applyTheme = theme => {
        root.setAttribute('data-theme', theme);
        if (themeToggle) {
            const isDark = theme === 'dark';
            themeToggle.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
            if (themeLabel) themeLabel.textContent = isDark ? 'Light' : 'Dark';
        }
    };

    try {
        const savedTheme = localStorage.getItem(themeStorageKey);
        const preferredTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        applyTheme(savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : preferredTheme);
    } catch {
        applyTheme(window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    }

    let themeTimer;
    themeToggle?.addEventListener('click', () => {
        const nextTheme = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            root.classList.add('theme-transitioning');
            window.clearTimeout(themeTimer);
            themeTimer = window.setTimeout(() => root.classList.remove('theme-transitioning'), 380);
        }
        applyTheme(nextTheme);
        try { localStorage.setItem(themeStorageKey, nextTheme); } catch {}
    });

    const header = document.getElementById('siteHeader');
    const toggle = document.getElementById('navToggle');
    const nav = document.getElementById('primaryNav');
    const navLinks = [...nav.querySelectorAll('a[href^="#"]:not(.btn)')];
    const sections = [...document.querySelectorAll('main section[id]')];

    /* ---------- Header shadow + active link (throttled with rAF) ---------- */
    let ticking = false;
    const progressBar = document.getElementById('progressBar');
    const progressTrack = progressBar ? progressBar.parentElement : null;
    let scrollIdleTimer;
    const onScroll = () => {
        header.classList.toggle('scrolled', window.scrollY > 8);
        if (progressBar) {
            const max = document.documentElement.scrollHeight - window.innerHeight;
            progressBar.style.setProperty('--p', max > 0 ? Math.min(1, window.scrollY / max).toFixed(4) : 0);
        }
        const probe = window.scrollY + (header.offsetHeight || 68) + window.innerHeight * 0.25;
        let current = '';
        sections.forEach(s => { if (probe >= s.offsetTop) current = s.id; });
        navLinks.forEach(l => l.classList.toggle('active', l.getAttribute('href') === '#' + current));
        ticking = false;
    };
    window.addEventListener('scroll', () => {
        root.classList.add('is-scrolling');
        if (progressTrack) {
            progressTrack.classList.add('is-visible');
        }
        window.clearTimeout(scrollIdleTimer);
        scrollIdleTimer = window.setTimeout(() => {
            root.classList.remove('is-scrolling');
            if (progressTrack) progressTrack.classList.remove('is-visible');
        }, 800);
        if (!ticking) { ticking = true; requestAnimationFrame(onScroll); }
    }, { passive: true });
    onScroll();

    /* ---------- Mobile menu ---------- */
    const setMenu = open => {
        nav.classList.toggle('open', open);
        toggle.setAttribute('aria-expanded', String(open));
        toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    };
    toggle.addEventListener('click', () => setMenu(!nav.classList.contains('open')));
    nav.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
    document.addEventListener('click', e => {
        if (nav.classList.contains('open') && !header.contains(e.target)) setMenu(false);
    });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && nav.classList.contains('open')) { setMenu(false); toggle.focus(); }
    });
    // Reset if the viewport is resized up to desktop while the menu is open
    window.matchMedia('(min-width: 961px)').addEventListener('change', e => { if (e.matches) setMenu(false); });

    /* ---------- Queue sign: the number rolls up to 001 once on load ---------- */
    const serving = document.getElementById('nowServing');
    if (serving && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        let n = 0;
        const target = 1;
        const tick = () => {
            serving.textContent = String(n).padStart(3, '0');
            if (n < target) { n += 1; setTimeout(tick, 420); }
        };
        serving.textContent = '000';
        setTimeout(tick, 600);
    }

    /* ---------- Reveal on scroll ---------- */
    const revealEls = document.querySelectorAll('.reveal');
    if ('IntersectionObserver' in window) {
        let initialReveal = true;
        const io = new IntersectionObserver((entries, obs) => {
            const applyReveal = () => {
                entries.forEach(en => {
                    if (en.isIntersecting) { en.target.classList.add('in'); obs.unobserve(en.target); }
                });
            };
            if (initialReveal) {
                initialReveal = false;
                requestAnimationFrame(() => requestAnimationFrame(applyReveal));
            } else {
                requestAnimationFrame(applyReveal);
            }
        }, { threshold: 0.08, rootMargin: '0px 0px -40px 0px' });
        revealEls.forEach(el => io.observe(el));
    } else {
        revealEls.forEach(el => el.classList.add('in'));
    }

    /* ---------- FAQ accordion: one item open at a time ---------- */
    const faqItems = document.querySelectorAll('.faq details');
    const reducedFaqMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const closeFaqItem = item => {
        if (!item.open || item.classList.contains('is-closing')) return;
        if (reducedFaqMotion) {
            item.open = false;
            return;
        }

        const answer = item.querySelector('.faq-answer');
        item.classList.add('is-closing');
        let finished = false;
        const finishClose = () => {
            if (finished) return;
            finished = true;
            answer.removeEventListener('transitionend', onTransitionEnd);
            if (item.classList.contains('is-closing')) {
                item.open = false;
                item.classList.remove('is-closing');
            }
        };
        const onTransitionEnd = event => {
            if (event.target === answer && event.propertyName === 'grid-template-rows') finishClose();
        };
        answer.addEventListener('transitionend', onTransitionEnd);
        window.setTimeout(finishClose, 450);
    };

    faqItems.forEach(item => {
        item.querySelector('summary').addEventListener('click', event => {
            event.preventDefault();
            if (item.open) {
                if (item.classList.contains('is-closing')) item.classList.remove('is-closing');
                else closeFaqItem(item);
                return;
            }

            faqItems.forEach(other => { if (other !== item) closeFaqItem(other); });
            item.open = true;
        });
    });

    /* ---------- Clean URL: smooth-scroll to sections without adding #hash ---------- */
    const web = location.protocol.startsWith('http');
    const cleanPath = () => location.pathname.replace(/index\.html$/, '') + location.search;
    const stripUrl = () => { if (web) { try { history.replaceState(null, '', cleanPath()); } catch (_) {} } };
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    document.addEventListener('click', e => {
        const a = e.target.closest('a[href^="#"]');
        if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return;
        const id = a.getAttribute('href').slice(1);
        const target = id ? document.getElementById(id) : document.body;
        if (!target) return;
        e.preventDefault();
        target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
        if (id && id !== 'main') target.setAttribute('tabindex', '-1');
        stripUrl();
    });

    // If someone opens a link that already has a #hash or /index.html, scroll there, then tidy the URL
    if (location.hash) {
        const t = document.getElementById(decodeURIComponent(location.hash.slice(1)));
        if (t) setTimeout(() => t.scrollIntoView(), 0);
    }
    stripUrl();

    /* ---------- Contact form: three-step inquiry wizard ---------- */
    const form = document.getElementById('contactForm');
    const wizard = document.getElementById('contactWizard');
    if (form && wizard) {
        const toast = (icon, title, text, options = {}) => {
            if (window.Swal) {
                return Swal.fire({ icon, title, text, confirmButtonColor: '#df6e23', ...options });
            }
            alert(title + '\n' + text); // fallback if the CDN script is blocked
        };

        const steps = [...form.querySelectorAll('.wizard-step')];
        const viewport = document.getElementById('wizardViewport');
        const meter = document.getElementById('wizardMeter');
        const meterFill = document.getElementById('wizardMeterFill');
        const countEl = document.getElementById('wizardCount');
        const labelEl = document.getElementById('wizardLabel');
        const emailInput = document.getElementById('f-email');
        const emailError = document.getElementById('emailError');
        const sendBtn = document.getElementById('sendBtn');
        const inquiryStatus = document.getElementById('inquiryStatus');
        const hiddenType = document.getElementById('fieldType');
        const hiddenSize = document.getElementById('fieldSize');
        const hiddenMessage = document.getElementById('fieldMessage');
        const subjectInput = document.getElementById('formSubject');
        const stepLabels = ['Project type', 'Project size', 'Email'];
        const reduceWizardMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const selections = { project_type: '', project_size: '' };
        let currentStep = 0;
        let stepAnimating = false;
        let sending;
        let deliveryUnconfirmed = false;
        let retryAfter = 0;

        const updateProgress = () => {
            meterFill.style.width = ((currentStep + 1) / steps.length * 100) + '%';
            meter.setAttribute('aria-valuenow', String(currentStep + 1));
            countEl.textContent = 'Step ' + (currentStep + 1) + ' of ' + steps.length;
            labelEl.textContent = stepLabels[currentStep];
        };

        const focusStep = index => {
            const heading = steps[index].querySelector('.wizard-question');
            if (heading) heading.focus({ preventScroll: true });
        };

        /* Animate the height and slide the old step out / new step in. */
        const showStep = (index, direction) => {
            if (stepAnimating || index === currentStep || index < 0 || index >= steps.length) return;
            const from = steps[currentStep];
            const to = steps[index];

            if (reduceWizardMotion) {
                from.classList.remove('is-active');
                to.classList.add('is-active');
                currentStep = index;
                updateProgress();
                focusStep(index);
                return;
            }

            stepAnimating = true;
            viewport.style.height = from.offsetHeight + 'px';
            viewport.style.setProperty('--dir', direction < 0 ? '-1' : '1');

            from.classList.remove('is-active');
            from.classList.add('is-leaving');
            to.classList.add('is-active', 'is-entering');

            void to.offsetHeight; // measure the incoming step before resizing
            viewport.style.height = to.offsetHeight + 'px';
            currentStep = index;
            updateProgress();

            let finished = false;
            const finish = () => {
                if (finished) return;
                finished = true;
                from.classList.remove('is-leaving');
                to.classList.remove('is-entering');
                viewport.style.height = '';
                stepAnimating = false;
                focusStep(index);
            };
            to.addEventListener('animationend', finish, { once: true });
            window.setTimeout(finish, 500); // safety net if the animation is skipped
        };

        /* Choice buttons: only one selected per question. */
        form.querySelectorAll('.choice-grid').forEach(group => {
            const choices = [...group.querySelectorAll('.choice')];
            const step = group.closest('.wizard-step');
            const clearWrap = step.querySelector('[data-clear-wrap]');
            const clearButton = step.querySelector('[data-clear]');
            const next = step.querySelector('[data-next]');
            const field = choices[0].dataset.field;

            const select = (choice, moveFocus) => {
                choices.forEach(other => {
                    const on = other === choice;
                    other.setAttribute('aria-checked', String(on));
                    other.tabIndex = on ? 0 : -1;
                });
                selections[field] = choice.dataset.value;
                if (next) next.disabled = false;
                if (clearWrap) clearWrap.classList.add('is-visible');
                if (moveFocus) choice.focus();
            };

            const clear = () => {
                selections[field] = '';
                choices.forEach((choice, i) => {
                    choice.setAttribute('aria-checked', 'false');
                    choice.tabIndex = i === 0 ? 0 : -1;
                });
                if (next) next.disabled = true;
                if (clearWrap) clearWrap.classList.remove('is-visible');
                choices[0].focus();
            };

            choices.forEach((choice, i) => {
                choice.tabIndex = i === 0 ? 0 : -1;
                choice.addEventListener('click', () => select(choice, false));
                choice.addEventListener('keydown', event => {
                    if (event.key === ' ' || event.key === 'Enter') {
                        event.preventDefault();
                        select(choice, true);
                        return;
                    }
                    let dir = 0;
                    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') dir = 1;
                    else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') dir = -1;
                    else return;
                    event.preventDefault();
                    const nextChoice = choices[(choices.indexOf(choice) + dir + choices.length) % choices.length];
                    select(nextChoice, true);
                });
            });

            if (clearButton) clearButton.addEventListener('click', clear);
        });

        form.querySelectorAll('[data-next]').forEach(button => {
            button.addEventListener('click', () => {
                const index = steps.indexOf(button.closest('.wizard-step'));
                if (index === 0 && !selections.project_type) return;
                if (index === 1 && !selections.project_size) return;
                showStep(index + 1, 1);
            });
        });

        form.querySelectorAll('[data-back]').forEach(button => {
            button.addEventListener('click', () => {
                showStep(steps.indexOf(button.closest('.wizard-step')) - 1, -1);
            });
        });

        const isValidEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);

        emailInput.addEventListener('input', () => {
            if (!emailError.hidden) {
                emailError.hidden = true;
                emailInput.removeAttribute('aria-invalid');
            }
        });

        const resetWizard = () => {
            form.reset();
            selections.project_type = '';
            selections.project_size = '';
            hiddenType.value = '';
            hiddenSize.value = '';
            hiddenMessage.value = '';
            form.querySelectorAll('.choice').forEach(choice => choice.setAttribute('aria-checked', 'false'));
            form.querySelectorAll('.choice-grid').forEach(group => {
                [...group.querySelectorAll('.choice')].forEach((choice, i) => { choice.tabIndex = i === 0 ? 0 : -1; });
            });
            form.querySelectorAll('[data-next]').forEach(button => { button.disabled = true; });
            form.querySelectorAll('[data-clear-wrap]').forEach(wrap => wrap.classList.remove('is-visible'));
            emailError.hidden = true;
            emailInput.removeAttribute('aria-invalid');
            sendBtn.disabled = false;
            sendBtn.textContent = 'Send inquiry';
            currentStep = 0;
            steps.forEach((step, i) => step.classList.toggle('is-active', i === 0));
            viewport.style.height = '';
            updateProgress();
        };

        const showDraftStatus = () => {
            if (deliveryUnconfirmed || sending) return;
            if (!navigator.onLine) {
                inquiryStatus.textContent = 'You’re offline. Your draft is kept on this page. Reconnect before sending.';
            } else if (inquiryStatus.textContent.startsWith('You’re offline.')) {
                inquiryStatus.textContent = 'Your draft is still here. Use Send inquiry when you’re ready.';
            }
        };

        window.addEventListener('offline', () => {
            if (sending) {
                inquiryStatus.textContent = 'Connection lost while sending.';
                sending.abort();
            } else {
                showDraftStatus();
            }
        });
        window.addEventListener('online', showDraftStatus);
        showDraftStatus();

        form.addEventListener('submit', async event => {
            event.preventDefault();
            if (sending || deliveryUnconfirmed) return;
            if (!navigator.onLine) {
                showDraftStatus();
                return;
            }
            if (Date.now() < retryAfter) return;
            const email = emailInput.value.trim();

            if (!isValidEmail(email)) {
                emailError.hidden = false;
                emailInput.setAttribute('aria-invalid', 'true');
                emailInput.focus();
                return;
            }
            if (!selections.project_type || !selections.project_size) {
                return toast('warning', 'Almost there', 'Please finish the first two questions.');
            }

            hiddenType.value = selections.project_type;
            hiddenSize.value = selections.project_size;
            subjectInput.value = 'New project inquiry: ' + selections.project_type + ' · ' + selections.project_size;

            const submitted = new Date().toLocaleString('en-PH', {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: 'Asia/Manila'
            });

            hiddenMessage.value = [
                'New project inquiry',
                '--------------------------------',
                'Project type: ' + selections.project_type,
                'Project size: ' + selections.project_size,
                'Email: ' + email,
                'Submitted: ' + submitted + ' (PHT)',
                '',
                'Reply directly to this email to reach the sender.'
            ].join('\n');

            sendBtn.disabled = true;
            sendBtn.textContent = 'Sending…';
            inquiryStatus.textContent = 'Sending your inquiry…';
            sending = new AbortController();

            try {
                const data = Object.fromEntries(new FormData(form));
                const { res, result } = await withRecoveryTimeout(async signal => {
                    const res = await fetch(form.action, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                        body: JSON.stringify(data),
                        signal
                    });
                    const result = await res.json().catch(error => {
                        if (signal.aborted) throw error;
                        return null;
                    });
                    return { res, result };
                }, sending.signal);

                if (res.ok && result?.success === true) {
                    inquiryStatus.textContent = 'Your inquiry was sent.';
                    toast('success', 'Sent!', 'Thanks for reaching out. I will reply to ' + email + ' soon.', {
                        timer: 15000,
                        timerProgressBar: true
                    });
                    resetWizard();
                } else if (res.status === 429) {
                    const header = res.headers.get('Retry-After');
                    const seconds = header && /^\d+$/.test(header) ? Number(header) * 1000 : NaN;
                    const when = Number.isFinite(seconds) ? Date.now() + seconds : Date.parse(header);
                    retryAfter = Number.isFinite(when) ? Math.max(Date.now(), when) : Date.now();
                    inquiryStatus.textContent = retryAfter > Date.now()
                        ? `Too many attempts. Try again after ${new Date(retryAfter).toLocaleTimeString()}.`
                        : 'Too many attempts. Wait a moment before trying again.';
                } else if (result?.success === false && (res.ok || (res.status >= 400 && res.status < 500))) {
                    inquiryStatus.textContent = 'The inquiry was rejected. Check your email address or contact me by email.';
                } else {
                    throw new Error('Inquiry delivery was not confirmed.');
                }
            } catch (error) {
                deliveryUnconfirmed = true;
                const message = error.name === 'TimeoutError' ? 'Sending timed out.' : 'Delivery could not be confirmed.';
                inquiryStatus.textContent = `${message} Your draft is still here. Email me to check if I received it before sending another inquiry.`;
            } finally {
                sending = undefined;
                sendBtn.disabled = deliveryUnconfirmed;
                sendBtn.textContent = deliveryUnconfirmed ? 'Delivery unconfirmed' : 'Send inquiry';
            }
        });

        updateProgress();
    }
});
