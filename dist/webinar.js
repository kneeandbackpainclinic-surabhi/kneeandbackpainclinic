// Webinar Registration, Attribution Preservation & Privacy-Safe Funnel Tracking
// Dr. Surabhi Vaidya · Charak Health Solutions

(function () {
  'use strict';

  var activeWebinar = {
    webinar_id: 'webinar_2027_01_17',
    date_display: 'Sunday, 17 January 2027',
    time_display: '11:00 AM IST',
    timezone: 'Asia/Kolkata',
    effective_status: 'open'
  };

  var formStarted = false;
  var videoEventsFired = { play: false, half: false, complete: false };

  function detectDeviceType() {
    try {
      var w = window.innerWidth || screen.width || 1024;
      var ua = (navigator.userAgent || '').toLowerCase();
      if (/ipad|tablet/.test(ua) || (w >= 641 && w <= 1024 && 'ontouchstart' in window)) return 'tablet';
      if (/mobi|android|iphone|ipod/.test(ua) || w <= 640) return 'mobile';
      return 'desktop';
    } catch (e) {
      return 'unknown';
    }
  }

  function getOrCreateId(storage, key, prefix) {
    try {
      var val = storage.getItem(key);
      if (!val) {
        val = prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
        storage.setItem(key, val);
      }
      return val;
    } catch (e) {
      return prefix + '_' + Date.now().toString(36);
    }
  }

  function getVisitorId() {
    return getOrCreateId(window.localStorage, 'webinar_visitor_id', 'vis');
  }

  function getSessionId() {
    return getOrCreateId(window.sessionStorage, 'clinic_session_id', 'sess');
  }

  function captureAttribution() {
    var keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'gbraid', 'wbraid', 'fbclid'];
    var out = {};
    try {
      var params = new URLSearchParams(window.location.search);
      keys.forEach(function (k) {
        var fromUrl = params.get(k);
        if (fromUrl) {
          out[k] = fromUrl;
          window.sessionStorage.setItem('lead_' + k, fromUrl);
          window.localStorage.setItem('lead_' + k, fromUrl);
        } else {
          var saved = window.sessionStorage.getItem('lead_' + k) || window.localStorage.getItem('lead_' + k) || '';
          if (saved) out[k] = saved;
        }
      });
      out.referrer = document.referrer || window.sessionStorage.getItem('lead_referrer') || '';
      if (document.referrer && !window.sessionStorage.getItem('lead_referrer')) {
        window.sessionStorage.setItem('lead_referrer', document.referrer);
      }
      out.device_type = detectDeviceType();
    } catch (e) {}
    return out;
  }

  function deriveClientSource(attr) {
    var gclid = (attr.gclid || '').trim();
    var gbraid = (attr.gbraid || '').trim();
    var wbraid = (attr.wbraid || '').trim();
    var utmSrc = (attr.utm_source || '').trim().toLowerCase();
    var utmMed = (attr.utm_medium || '').trim().toLowerCase();
    var ref = (attr.referrer || '').trim().toLowerCase();
    if (gclid || gbraid || wbraid || utmSrc === 'google' || utmSrc === 'google_ads' || utmSrc === 'adwords') return 'google_ads';
    if (utmSrc.indexOf('whatsapp') !== -1 || utmMed.indexOf('whatsapp') !== -1 || utmSrc === 'wa') return 'whatsapp';
    if (utmSrc.indexOf('youtube') !== -1 || ref.indexOf('youtube.com') !== -1 || ref.indexOf('youtu.be') !== -1) return 'youtube';
    if (utmSrc.indexOf('facebook') !== -1 || utmSrc.indexOf('instagram') !== -1 || utmSrc === 'meta' || utmSrc === 'fb' || utmSrc === 'ig' || attr.fbclid) return 'meta';
    if (utmSrc) return utmSrc.replace(/[^a-z0-9_-]/g, '_');
    if (ref.indexOf('google.') !== -1) return 'organic_search';
    if (ref) return 'referral';
    return 'direct';
  }

  // Strictly non-PII tracking to analytics and backend funnel log
  function trackFunnelStage(stage, extra) {
    try {
      var attr = captureAttribution();
      var source = deriveClientSource(attr);
      var payload = Object.assign({
        action: 'track',
        webinar_id: activeWebinar.webinar_id,
        stage: stage,
        source: source,
        visitor_id: getVisitorId(),
        session_id: getSessionId(),
        utm_source: attr.utm_source || '',
        utm_medium: attr.utm_medium || '',
        utm_campaign: attr.utm_campaign || '',
        utm_content: attr.utm_content || '',
        utm_term: attr.utm_term || '',
        gclid: attr.gclid || '',
        gbraid: attr.gbraid || '',
        wbraid: attr.wbraid || '',
        device_type: attr.device_type || detectDeviceType()
      }, extra || {});

      if (payload.meta) {
        delete payload.meta.name;
        delete payload.meta.phone;
        delete payload.meta.email;
      }

      fetch('/api/get-webinar-metrics', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).catch(function () {});

      // Push diagnostic event to dataLayer (kept separate from primary Google Ads conversions)
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        event: stage,
        webinar_id: activeWebinar.webinar_id,
        acquisition_source: source,
        device_type: payload.device_type,
        button_location: payload.button_location || undefined
      });
    } catch (e) {}
  }

  function normalizePhone(raw) {
    var digits = String(raw || '').replace(/[^0-9]/g, '');
    if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) return digits;
    if (digits.length > 10) {
      var tail = digits.slice(-10);
      if (/^[6-9]\d{9}$/.test(tail)) return tail;
    }
    return '';
  }

  function applyEventToDom(ev) {
    if (!ev) return;
    activeWebinar = ev;

    var dtStr = ev.date_display + ' · ' + ev.time_display;
    var elBar = document.getElementById('bar-event-datetime');
    var elHeroDt = document.getElementById('hero-event-datetime');
    var elCardDt = document.getElementById('form-card-datetime');
    var elSpeakerDt = document.getElementById('speaker-event-datetime');
    var elStickyDt = document.getElementById('sticky-event-datetime');
    var elFinalDt = document.getElementById('final-cta-datetime');
    var elVideoDt = document.getElementById('video-event-datetime');

    if (elBar) elBar.textContent = dtStr;
    if (elHeroDt) elHeroDt.textContent = dtStr;
    if (elCardDt) elCardDt.textContent = dtStr + ' (' + (ev.timezone || 'Asia/Kolkata') + ')';
    if (elSpeakerDt) elSpeakerDt.textContent = dtStr + ' (' + (ev.timezone || 'Asia/Kolkata') + ')';
    if (elStickyDt) elStickyDt.textContent = dtStr + ' · Live Only';
    if (elVideoDt) elVideoDt.textContent = dtStr;
    if (elFinalDt) elFinalDt.textContent = dtStr + ' · Joining details sent to your WhatsApp number · Live only, no recording will be shared.';

    renderWebinarVideo(ev.video_url || '');

    var regForm = document.getElementById('webinar-register-form');
    var waitForm = document.getElementById('webinar-waitlist-form');
    var formTitle = document.getElementById('form-card-title');
    var formTag = document.getElementById('form-status-tag');

    if (ev.effective_status === 'waitlist') {
      if (regForm) regForm.style.display = 'none';
      if (waitForm) waitForm.style.display = 'block';
      if (formTitle) formTitle.textContent = 'Join the Waitlist for the Next Live Session';
      if (formTag) formTag.textContent = 'Session Closed · Waitlist Open';
      document.querySelectorAll('.webinar-cta-link').forEach(function (cta) {
        cta.textContent = 'Join the Waitlist for the Next Webinar';
        cta.setAttribute('href', '#webinar-waitlist-form');
      });
    } else if (ev.effective_status === 'next_session' && ev.next_session && ev.next_session.date_display) {
      var nextDt = ev.next_session.date_display + ' · ' + (ev.next_session.time_display || '11:00 AM IST');
      if (elBar) elBar.textContent = nextDt;
      if (elHeroDt) elHeroDt.textContent = nextDt;
      if (elCardDt) elCardDt.textContent = nextDt + ' (Asia/Kolkata)';
      if (elSpeakerDt) elSpeakerDt.textContent = nextDt + ' (Asia/Kolkata)';
      if (elStickyDt) elStickyDt.textContent = nextDt + ' · Live Only';
      if (elVideoDt) elVideoDt.textContent = nextDt;
      if (elFinalDt) elFinalDt.textContent = nextDt + ' · Joining details sent to your WhatsApp number · Live only, no recording will be shared.';
      if (ev.next_session.webinar_id) activeWebinar.webinar_id = ev.next_session.webinar_id;
    }
  }

  function extractYouTubeId(url) {
    if (!url) return '';
    var m = String(url).match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    return m ? m[1] : '';
  }

  function renderWebinarVideo(rawUrl) {
    var section = document.getElementById('webinar-video-section');
    var container = document.getElementById('webinar-video-container');
    if (!section || !container) return;

    var url = String(rawUrl || '').trim();
    if (!url) {
      section.style.display = 'none';
      container.innerHTML = '';
      return;
    }

    section.style.display = 'block';
    if (container.getAttribute('data-loaded-url') === url) return;
    container.setAttribute('data-loaded-url', url);

    var ytId = extractYouTubeId(url);
    if (ytId) {
      // Evergreen lazy-loaded YouTube embed (no autoplay until user clicks)
      var posterBtn = document.createElement('button');
      posterBtn.type = 'button';
      posterBtn.className = 'video-lazy-poster';
      posterBtn.setAttribute('aria-label', 'Play Dr. Surabhi Vaidya webinar invitation video');
      posterBtn.innerHTML =
        '<img src="https://img.youtube.com/vi/' + ytId + '/hqdefault.jpg" alt="Webinar invitation video thumbnail" loading="lazy">' +
        '<span class="video-play-btn" aria-hidden="true"></span>';

      posterBtn.addEventListener('click', function () {
        if (!videoEventsFired.play) {
          videoEventsFired.play = true;
          trackFunnelStage('webinar_video_play');
        }
        var iframe = document.createElement('iframe');
        iframe.id = 'webinar-yt-iframe';
        iframe.src = 'https://www.youtube.com/embed/' + ytId + '?autoplay=1&rel=0&enablejsapi=1';
        iframe.title = 'Dr. Surabhi Vaidya Webinar Invitation Video';
        iframe.loading = 'lazy';
        iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
        iframe.allowFullscreen = true;
        container.innerHTML = '';
        container.appendChild(iframe);
        attachYouTubeProgressTracker(iframe);
      });

      container.innerHTML = '';
      container.appendChild(posterBtn);
      return;
    }

    // Direct HTML5 Video (MP4 / WebM) with lazy preload="none" & no autoplay
    if (/\.(mp4|webm|ogg)(\?.*)?$/i.test(url)) {
      var video = document.createElement('video');
      video.controls = true;
      video.preload = 'none';
      video.playsInline = true;
      video.src = url;
      video.addEventListener('play', function () {
        if (!videoEventsFired.play) {
          videoEventsFired.play = true;
          trackFunnelStage('webinar_video_play');
        }
      });
      video.addEventListener('timeupdate', function () {
        if (!videoEventsFired.half && video.duration > 0 && video.currentTime / video.duration >= 0.5) {
          videoEventsFired.half = true;
          trackFunnelStage('webinar_video_50');
        }
      });
      video.addEventListener('ended', function () {
        if (!videoEventsFired.complete) {
          videoEventsFired.complete = true;
          trackFunnelStage('webinar_video_complete');
        }
      });
      container.innerHTML = '';
      container.appendChild(video);
      return;
    }

    // Generic iframe embed (e.g. Vimeo) with lazy loading and no autoplay
    var safeFrame = document.createElement('iframe');
    safeFrame.src = url;
    safeFrame.loading = 'lazy';
    safeFrame.title = 'Dr. Surabhi Vaidya Webinar Invitation Video';
    safeFrame.allow = 'fullscreen; picture-in-picture';
    safeFrame.allowFullscreen = true;
    container.innerHTML = '';
    container.appendChild(safeFrame);
  }

  function attachYouTubeProgressTracker(iframe) {
    try {
      var pollTimer = null;
      var setupPlayer = function () {
        if (!window.YT || !window.YT.Player) return;
        new window.YT.Player(iframe, {
          events: {
            onStateChange: function (ev) {
              if (ev.data === window.YT.PlayerState.PLAYING) {
                if (!videoEventsFired.play) {
                  videoEventsFired.play = true;
                  trackFunnelStage('webinar_video_play');
                }
                if (!pollTimer) {
                  pollTimer = setInterval(function () {
                    try {
                      var dur = ev.target.getDuration();
                      var cur = ev.target.getCurrentTime();
                      if (!videoEventsFired.half && dur > 0 && cur / dur >= 0.5) {
                        videoEventsFired.half = true;
                        trackFunnelStage('webinar_video_50');
                      }
                    } catch (e) {}
                  }, 1500);
                }
              } else if (ev.data === window.YT.PlayerState.ENDED) {
                if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
                if (!videoEventsFired.complete) {
                  videoEventsFired.complete = true;
                  trackFunnelStage('webinar_video_complete');
                }
              }
            }
          }
        });
      };

      if (window.YT && window.YT.Player) {
        setupPlayer();
      } else {
        var prevReady = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = function () {
          if (typeof prevReady === 'function') prevReady();
          setupPlayer();
        };
        if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
          var s = document.createElement('script');
          s.src = 'https://www.youtube.com/iframe_api';
          s.async = true;
          document.head.appendChild(s);
        }
      }
    } catch (e) {}
  }

  function setupSecondaryClickTracking() {
    document.querySelectorAll('[data-track-event="consultation_click"], a[href="/consultation"]').forEach(function (el) {
      el.addEventListener('click', function () {
        trackFunnelStage('consultation_click', {
          button_location: el.getAttribute('data-cta-location') || 'site_link'
        });
      });
    });

    document.querySelectorAll('[data-track-event="call_click"], a[href^="tel:"]').forEach(function (el) {
      el.addEventListener('click', function () {
        trackFunnelStage('call_click', {
          button_location: el.getAttribute('data-cta-location') || 'site_link'
        });
      });
    });
  }

  function setupStickyBarVisibility() {
    var stickyBar = document.getElementById('sticky-booking-bar');
    var formTarget = document.getElementById('webinar-form-card') || document.getElementById('webinar-register-form');
    if (!stickyBar || !formTarget || !('IntersectionObserver' in window)) return;

    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          stickyBar.classList.add('is-hidden');
        } else {
          stickyBar.classList.remove('is-hidden');
        }
      });
    }, { threshold: 0.05 });

    observer.observe(formTarget);
  }

  function setupCtaClicks() {
    document.querySelectorAll('.webinar-cta-link').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        var loc = btn.getAttribute('data-cta-location') || 'unknown';
        trackFunnelStage('register_cta_click', { button_location: loc });

        var targetSelector = activeWebinar.effective_status === 'waitlist' ? '#webinar-waitlist-form' : '#webinar-register-form';
        var formEl = document.querySelector(targetSelector);
        var cardEl = document.getElementById('webinar-form-card') || formEl;
        if (formEl) {
          e.preventDefault();
          var isMobile = window.innerWidth <= 768;
          cardEl.scrollIntoView({ behavior: 'smooth', block: isMobile ? 'start' : 'center' });
          var firstInput = formEl.querySelector('input[type="text"]');
          if (firstInput) {
            setTimeout(function () { firstInput.focus({ preventScroll: true }); }, 350);
          }
        }
      });
    });
  }

  function setupFaqAccordion() {
    document.querySelectorAll('.faq-question').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        var item = btn.closest('.faq-item');
        if (!item) return;
        var isOpen = item.classList.contains('active') || item.classList.contains('open');

        document.querySelectorAll('.faq-item').forEach(function (other) {
          other.classList.remove('active', 'open');
          var q = other.querySelector('.faq-question');
          if (q) q.setAttribute('aria-expanded', 'false');
        });

        if (!isOpen) {
          item.classList.add('active', 'open');
          btn.setAttribute('aria-expanded', 'true');
        }
      });
    });
  }

  function setupRegistrationForm() {
    var form = document.getElementById('webinar-register-form');
    if (!form) return;

    var nameInput = document.getElementById('webinar-name');
    var phoneInput = document.getElementById('webinar-phone');
    var marketingInput = document.getElementById('webinar-marketing-consent');
    var submitBtn = document.getElementById('btn-webinar-submit');
    var errorBanner = document.getElementById('webinar-form-error-banner');

    function markFormStarted(ev) {
      if (formStarted) return;
      var val = ev && ev.target && typeof ev.target.value === 'string' ? ev.target.value.trim() : '';
      if (!val) return;
      formStarted = true;
      trackFunnelStage('registration_form_start');
    }

    // Trigger registration_form_start ONLY when user begins entering information (not focus/empty submit)
    [nameInput, phoneInput].forEach(function (el) {
      if (!el) return;
      el.addEventListener('input', markFormStarted);
    });

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (errorBanner) errorBanner.style.display = 'none';

      var rawName = (nameInput ? nameInput.value : '').trim();
      var cleanPhone = normalizePhone(phoneInput ? phoneInput.value : '');
      var nameInvalid = !rawName || rawName.length < 2;
      var phoneInvalid = !cleanPhone;

      if (nameInvalid) {
        document.getElementById('group-webinar-name')?.classList.add('has-error');
      } else {
        document.getElementById('group-webinar-name')?.classList.remove('has-error');
      }

      if (phoneInvalid) {
        document.getElementById('group-webinar-phone')?.classList.add('has-error');
      } else {
        document.getElementById('group-webinar-phone')?.classList.remove('has-error');
      }

      if (nameInvalid || phoneInvalid) {
        var valReason = (nameInvalid && phoneInvalid)
          ? 'validation_name_and_phone'
          : (nameInvalid ? 'validation_name' : 'validation_phone');
        trackFunnelStage('registration_form_error', { meta: { reason: valReason } });
        return;
      }

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Confirming your seat...';
      }

      var attr = captureAttribution();
      try {
        var resp = await fetch('/api/lead-intake?type=webinar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'webinar_registration',
            webinar_id: activeWebinar.webinar_id,
            name: rawName,
            phone: cleanPhone,
            marketing_consent: Boolean(marketingInput && marketingInput.checked),
            session_id: getSessionId(),
            visitor_id: getVisitorId(),
            utm_source: attr.utm_source || '',
            utm_medium: attr.utm_medium || '',
            utm_campaign: attr.utm_campaign || '',
            utm_content: attr.utm_content || '',
            utm_term: attr.utm_term || '',
            gclid: attr.gclid || '',
            gbraid: attr.gbraid || '',
            wbraid: attr.wbraid || '',
            fbclid: attr.fbclid || '',
            referrer: attr.referrer || '',
            device_type: attr.device_type || detectDeviceType()
          })
        });

        var data = await resp.json().catch(function () { return {}; });
        if (!resp.ok || !data.success) {
          if (data.waitlistRequired) {
            activeWebinar.effective_status = 'waitlist';
            applyEventToDom(activeWebinar);
            return;
          }
          throw new Error(data.error || 'Unable to register right now. Please try again.');
        }

        // Redirect to confirmation URL carrying only non-PII IDs & campaign params
        var confParams = new URLSearchParams({
          reg_id: data.registrationId,
          webinar_id: (data.webinar && data.webinar.webinar_id) || activeWebinar.webinar_id
        });
        if (data.alreadyRegistered) {
          confParams.set('repeat', '1');
        }
        ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'gbraid', 'wbraid'].forEach(function (k) {
          if (attr[k]) confParams.set(k, attr[k]);
        });

        // Cache non-PII confirmation message for instant render on confirmation page
        try {
          window.sessionStorage.setItem('webinar_conf_' + data.registrationId, JSON.stringify({
            registrationId: data.registrationId,
            alreadyRegistered: Boolean(data.alreadyRegistered),
            webinar: data.webinar,
            confirmationMessage: data.confirmationMessage
          }));
        } catch (errStore) {}

        window.location.href = '/webinar-confirmed?' + confParams.toString();
      } catch (err) {
        if (errorBanner) {
          errorBanner.textContent = err.message || 'Unable to save registration right now. Please try again.';
          errorBanner.style.display = 'block';
        }
        trackFunnelStage('registration_form_error', {
          meta: { reason: /network|fetch/i.test(err.message || '') ? 'network_error' : 'submission_failed' }
        });
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Reserve My Free Seat';
        }
      }
    });
  }

  function setupWaitlistForm() {
    var form = document.getElementById('webinar-waitlist-form');
    if (!form) return;

    var nameInput = document.getElementById('waitlist-name');
    var phoneInput = document.getElementById('waitlist-phone');
    var marketingInput = document.getElementById('waitlist-marketing-consent');
    var submitBtn = document.getElementById('btn-waitlist-submit');
    var feedback = document.getElementById('waitlist-feedback-banner');

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var rawName = (nameInput ? nameInput.value : '').trim();
      var cleanPhone = normalizePhone(phoneInput ? phoneInput.value : '');
      var hasErr = false;

      if (!rawName || rawName.length < 2) {
        document.getElementById('group-waitlist-name')?.classList.add('has-error');
        hasErr = true;
      } else {
        document.getElementById('group-waitlist-name')?.classList.remove('has-error');
      }

      if (!cleanPhone) {
        document.getElementById('group-waitlist-phone')?.classList.add('has-error');
        hasErr = true;
      } else {
        document.getElementById('group-waitlist-phone')?.classList.remove('has-error');
      }

      if (hasErr) return;

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Joining Waitlist...';
      }

      var attr = captureAttribution();
      try {
        var resp = await fetch('/api/lead-intake?type=waitlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'webinar_waitlist',
            webinar_id: activeWebinar.webinar_id,
            name: rawName,
            phone: cleanPhone,
            marketing_consent: Boolean(marketingInput && marketingInput.checked),
            session_id: getSessionId(),
            visitor_id: getVisitorId(),
            utm_source: attr.utm_source || '',
            utm_medium: attr.utm_medium || '',
            utm_campaign: attr.utm_campaign || '',
            utm_content: attr.utm_content || '',
            utm_term: attr.utm_term || '',
            gclid: attr.gclid || '',
            gbraid: attr.gbraid || '',
            wbraid: attr.wbraid || '',
            device_type: attr.device_type || detectDeviceType()
          })
        });
        var data = await resp.json().catch(function () { return {}; });
        if (!resp.ok || !data.success) {
          throw new Error(data.error || 'Unable to join waitlist right now.');
        }

        if (feedback) {
          feedback.className = 'webinar-waitlist-success';
          feedback.textContent = data.message;
          feedback.style.display = 'block';
        }
        if (submitBtn) submitBtn.style.display = 'none';
      } catch (err) {
        if (feedback) {
          feedback.className = 'webinar-alert-error';
          feedback.textContent = err.message;
          feedback.style.display = 'block';
        }
      } finally {
        if (submitBtn && submitBtn.style.display !== 'none') {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Join Waitlist for Next Live Session';
        }
      }
    });
  }

  document.addEventListener('DOMContentLoaded', async function () {
    captureAttribution();
    setupCtaClicks();
    setupSecondaryClickTracking();
    setupStickyBarVisibility();
    setupFaqAccordion();
    setupRegistrationForm();
    setupWaitlistForm();

    try {
      var resp = await fetch('/api/get-webinar-metrics?public=1');
      if (resp.ok) {
        var data = await resp.json();
        if (data && data.event) {
          applyEventToDom(data.event);
        }
        if (data && data.tracking) {
          window.sessionStorage.setItem('gads_tracking_cfg', JSON.stringify(data.tracking));
        }
      }
    } catch (e) {}

    // Track unique landing-page visitor after resolving active webinar ID
    trackFunnelStage('landing_page_view');
  });
})();
