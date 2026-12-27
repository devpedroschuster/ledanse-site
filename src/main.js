import './style.css'
import { formatBrPhone, isBrPhone } from '../lib/phone.js';

// CONFIGURAÇÃO E ENV
// O envio de e-mail acontece no servidor (/api/contact), junto com a validação
// do reCAPTCHA. Nenhuma credencial do EmailJS fica no bundle do navegador.
const RECAPTCHA_SITE_KEY = import.meta.env.VITE_RECAPTCHA_SITE_KEY;
const WHATSAPP_URL = 'https://wa.me/5551999598622';

// ALERTA DO FORMULÁRIO
// <dialog> nativo no lugar do SweetAlert2 (~78 KB a menos): já cuida do foco,
// da tecla Esc e do fundo inerte, e não depende de download extra.
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
let alertDialog = null;

const getAlertDialog = () => {
    if (alertDialog) return alertDialog;

    alertDialog = document.createElement('dialog');
    alertDialog.className = 'alert-dialog';
    alertDialog.setAttribute('aria-labelledby', 'alert-dialog-title');
    alertDialog.setAttribute('aria-describedby', 'alert-dialog-text');

    const icon = document.createElementNS(SVG_NAMESPACE, 'svg');
    icon.setAttribute('class', 'icon alert-dialog-icon');
    icon.setAttribute('aria-hidden', 'true');
    icon.appendChild(document.createElementNS(SVG_NAMESPACE, 'use'));

    const title = document.createElement('h2');
    title.id = 'alert-dialog-title';

    const text = document.createElement('p');
    text.id = 'alert-dialog-text';

    const form = document.createElement('form');
    form.method = 'dialog';
    const okButton = document.createElement('button');
    okButton.type = 'submit';
    okButton.className = 'btn-primary';
    okButton.textContent = 'OK';
    form.appendChild(okButton);

    // Só aparece nos erros: quem não conseguiu enviar tem outro caminho na hora.
    const whatsappLink = document.createElement('a');
    whatsappLink.className = 'alert-dialog-whatsapp';
    whatsappLink.href = WHATSAPP_URL;
    whatsappLink.target = '_blank';
    whatsappLink.rel = 'noopener noreferrer';
    whatsappLink.textContent = 'Falar no WhatsApp';

    alertDialog.append(icon, title, text, form, whatsappLink);
    // Clique fora da caixa fecha o alerta.
    alertDialog.addEventListener('click', (e) => {
        if (e.target === alertDialog) alertDialog.close();
    });
    document.body.appendChild(alertDialog);
    return alertDialog;
};

const showAlert = ({ title, text, type }) => {
    const dialog = getAlertDialog();
    dialog.dataset.type = type;
    dialog.querySelector('.alert-dialog-icon use').setAttribute('href', type === 'success' ? '#check' : '#x');
    dialog.querySelector('#alert-dialog-title').textContent = title;
    dialog.querySelector('#alert-dialog-text').textContent = text;
    dialog.querySelector('.alert-dialog-whatsapp').hidden = type === 'success';
    if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal();
        dialog.querySelector('button').focus();
    } else {
        alert(`${title}\n\n${text}`);
    }
};

// INJEÇÃO DINÂMICA reCAPTCHA
// Retorna uma promise que resolve quando o grecaptcha está pronto, para que o
// envio do formulário espere o script em vez de falhar se ele ainda não carregou.
// Se não ficar pronto em RECAPTCHA_LOAD_TIMEOUT_MS, falha e a próxima tentativa
// baixa de novo (bloqueadores podem trocar o script por um vazio, que "carrega"
// sem criar window.grecaptcha).
const RECAPTCHA_LOAD_TIMEOUT_MS = 15000;
let recaptchaPromise = null;
const loadRecaptcha = () => {
    if (recaptchaPromise) return recaptchaPromise;
    recaptchaPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        const fail = () => {
            clearTimeout(timer);
            recaptchaPromise = null;
            script.remove();
            reject(new Error('recaptcha_load_failed'));
        };
        const timer = setTimeout(fail, RECAPTCHA_LOAD_TIMEOUT_MS);
        script.src = `https://www.google.com/recaptcha/api.js?render=${RECAPTCHA_SITE_KEY}`;
        script.async = true;
        script.onload = () => {
            if (typeof window.grecaptcha?.ready !== 'function') return fail();
            window.grecaptcha.ready(() => {
                clearTimeout(timer);
                resolve(window.grecaptcha);
            });
        };
        script.onerror = fail;
        document.head.appendChild(script);
    });
    // Evita "unhandled rejection" quando o carregamento é antecipado.
    recaptchaPromise.catch(() => {});
    return recaptchaPromise;
};

const withTimeout = (promise, ms) => {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

// UTILITÁRIOS DE PERFORMANCE
// Roda o callback no máximo uma vez por quadro. Cada efeito tem o próprio
// controle: quando era compartilhado, o parallax impedia o cabeçalho de atualizar.
const onFrame = (callback) => {
    let ticking = false;
    return () => {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(() => {
            ticking = false;
            callback();
        });
    };
};

const phoneInput = document.getElementById('telefone');
if (phoneInput) {
    phoneInput.addEventListener('input', () => {
        phoneInput.value = formatBrPhone(phoneInput.value);
    });
}

// LIGHTBOX COM NAVEGAÇÃO E SWIPE NATIVO

const lightbox = document.getElementById('lightbox');
const lightboxImg = document.getElementById('lightbox-img');
const closeBtn = document.querySelector('.close-lightbox');
const prevBtn = document.querySelector('.lightbox-prev');
const nextBtn = document.querySelector('.lightbox-next');

let currentIndex = 0;
let currentVisibleItems = [];

const openLightbox = (e) => {
    const clickedItem = e.currentTarget; 
    const dataSrc = clickedItem.getAttribute('data-src');
    
    if (!dataSrc) return;

    const allVisible = Array.from(document.querySelectorAll('.gallery-item:not(.hidden)'));
    currentVisibleItems = allVisible.map(el => el.getAttribute('data-src')).filter(Boolean);
    
    currentIndex = currentVisibleItems.indexOf(dataSrc);
    
    if (currentIndex === -1) currentIndex = 0;
    
    lightboxImg.src = currentVisibleItems[currentIndex];
    lightbox.classList.add('active');
    document.body.style.overflow = 'hidden';
};

const closeLightbox = () => {
    if (lightbox) {
        lightbox.classList.remove('active');
        document.body.style.overflow = 'auto';
    }
};

const nextImage = (e) => {
    if (e) e.stopPropagation();
    if (currentVisibleItems.length === 0) return;
    currentIndex = (currentIndex + 1) % currentVisibleItems.length;
    if (lightboxImg) lightboxImg.src = currentVisibleItems[currentIndex];
};

const prevImage = (e) => {
    if (e) e.stopPropagation();
    if (currentVisibleItems.length === 0) return;
    currentIndex = (currentIndex - 1 + currentVisibleItems.length) % currentVisibleItems.length;
    if (lightboxImg) lightboxImg.src = currentVisibleItems[currentIndex];
};

document.querySelectorAll('.gallery-item').forEach(item => {
    item.addEventListener('click', openLightbox);
});

if (lightbox) {
    if (closeBtn) closeBtn.addEventListener('click', closeLightbox);
    if (nextBtn) nextBtn.addEventListener('click', nextImage);
    if (prevBtn) prevBtn.addEventListener('click', prevImage);
    
    lightbox.addEventListener('click', (e) => {
        if (e.target === lightbox) closeLightbox();
    });
    
    document.addEventListener('keydown', (e) => {
        if (!lightbox.classList.contains('active')) return;
        if (e.key === 'Escape') closeLightbox();
        if (e.key === 'ArrowRight') nextImage();
        if (e.key === 'ArrowLeft') prevImage();
    });

    let touchStartX = 0;
    let touchEndX = 0;

    lightbox.addEventListener('touchstart', e => {
        touchStartX = e.changedTouches[0].screenX;
    }, { passive: true });

    lightbox.addEventListener('touchend', e => {
        touchEndX = e.changedTouches[0].screenX;
        handleSwipe();
    }, { passive: true });

    const handleSwipe = () => {
        const swipeThreshold = 50; 
        
        if (touchEndX < touchStartX - swipeThreshold) {
            nextImage(); 
        }
        if (touchEndX > touchStartX + swipeThreshold) {
            prevImage(); 
        }
    };
}

// VALIDAÇÃO INLINE DE FORMULÁRIO
const validateField = (field) => {
    const errorMsg = field.nextElementSibling;
    let isValid = true;
    let message = '';

    if (field.value.trim() === '') {
        isValid = false;
        message = 'Este campo é obrigatório.';
    } else if (field.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(field.value)) {
        isValid = false;
        message = 'Insira um e-mail válido.';
    } else if (field.type === 'tel' && !isBrPhone(field.value)) {
        isValid = false;
        message = 'Insira um telefone válido com DDD.';
    }

    if (!isValid) {
        field.classList.add('input-error');
        if (errorMsg && errorMsg.classList.contains('error-msg')) {
            errorMsg.textContent = message;
            errorMsg.classList.add('visible');
        }
    } else {
        field.classList.remove('input-error');
        if (errorMsg && errorMsg.classList.contains('error-msg')) {
            errorMsg.classList.remove('visible');
        }
    }
    return isValid;
};

const formInputs = document.querySelectorAll('#contactForm input, #contactForm select, #contactForm textarea');
formInputs.forEach(input => {
    input.addEventListener('blur', () => validateField(input));
    input.addEventListener('input', () => {
        if (input.classList.contains('input-error')) validateField(input);
    });
});

// ENVIO DO FORMULÁRIO E GA4
// "reason" vai para o Analytics (evento form_error), sem nenhum dado da pessoa.
const contactError = (reason, message) => Object.assign(new Error(message), { reason });

// Maior que a soma dos prazos do servidor (Redis, reCAPTCHA e EmailJS).
const CONTACT_TIMEOUT_MS = 30000;

const contactForm = document.getElementById('contactForm');
if (contactForm) {
    // O reCAPTCHA pesa ~360 KB: só é baixado quando a pessoa chega ao formulário.
    contactForm.addEventListener('focusin', () => { loadRecaptcha(); }, { once: true });
    if ('IntersectionObserver' in window) {
        const recaptchaObserver = new IntersectionObserver((entries, observer) => {
            if (entries.some(entry => entry.isIntersecting)) {
                observer.disconnect();
                loadRecaptcha();
            }
        }, { rootMargin: '200px 0px' });
        recaptchaObserver.observe(contactForm);
    }

    contactForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        let isFormValid = true;
        formInputs.forEach(input => {
            if (!validateField(input)) {
                isFormValid = false;
            }
        });

        if (!isFormValid) {
            const firstError = document.querySelector('.input-error');
            if (firstError) firstError.focus();
            return;
        }

        const btn = contactForm.querySelector('button[type="submit"]');
        const originalText = btn.textContent;

        try {
            btn.textContent = 'Enviando...';
            btn.disabled = true;

            let token;
            try {
                const grecaptcha = await loadRecaptcha();
                token = await withTimeout(grecaptcha.execute(RECAPTCHA_SITE_KEY, { action: 'submit' }), 10000);
            } catch {
                throw contactError('recaptcha', 'Não foi possível carregar a verificação de segurança. Verifique se algum bloqueador de anúncios está ativo, recarregue a página ou fale conosco pelo WhatsApp.');
            }

            const templateParams = {
                nome: document.getElementById('nome').value,
                email: document.getElementById('email').value,
                telefone: document.getElementById('telefone').value,
                tipo_evento: document.getElementById('tipo-evento').value,
                mensagem: document.getElementById('mensagem').value
            };

            let response;
            try {
                response = await withTimeout(fetch('/api/contact', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ token, ...templateParams })
                }), CONTACT_TIMEOUT_MS);
            } catch (err) {
                if (err.message === 'timeout') {
                    throw contactError('timeout', 'O servidor demorou para responder e não conseguimos confirmar o envio. Fale conosco pelo WhatsApp para garantir.');
                }
                throw contactError('network', 'Sem conexão com o servidor. Verifique sua internet e tente novamente.');
            }

            // A resposta pode não ser JSON (ex.: página de erro 504 da Vercel).
            const result = await response.json().catch(() => ({}));

            if (!response.ok || !result.success) {
                throw contactError(`http_${response.status}`, result.error ||'Não foi possível enviar sua mensagem no momento. Tente novamente ou fale conosco pelo WhatsApp.');
            }

            showAlert({
                title: 'Mensagem Enviada!',
                text: 'Entraremos em contato em breve para conversar sobre o seu evento.',
                type: 'success'
            });

            if (typeof gtag === 'function') {
                gtag('event', 'generate_lead', {
                    event_category: 'Formulário',
                    event_label: 'Orçamento Enviado',
                    tipo_evento: templateParams.tipo_evento
                });
            }

            contactForm.reset();
            formInputs.forEach(input => input.classList.remove('input-error'));

        } catch (error) {
            console.error(error);
            showAlert({
                title: 'Ops! Algo deu errado.',
                text: error.message || 'Não foi possível enviar sua mensagem no momento.',
                type: 'error'
            });
            if (typeof gtag === 'function') {
                gtag('event', 'form_error', { event_category: 'Formulário', reason: error.reason || 'unexpected' });
            }
        } finally {
            btn.textContent = originalText;
            btn.disabled = false;
        }
    });
}

// RASTREAMENTO GA4 - BOTÃO WHATSAPP
const btnZap = document.querySelector('#btn-whatsapp');
if(btnZap) {
    btnZap.addEventListener('click', () => {
        if (typeof gtag === 'function') {
            gtag('event', 'click_whatsapp', { event_category: 'Contato' });
        }
        window.open(WHATSAPP_URL,'_blank', 'noopener,noreferrer');
    });
}

// MOBILE MENU
const mobileBtn = document.querySelector('.mobile-menu-btn');
const navMenu = document.querySelector('.nav-menu');
const navLinks = document.querySelectorAll('.nav-menu a');

if (mobileBtn && navMenu) {
    const mobileBtnIconUse = mobileBtn.querySelector('use');

    mobileBtn.addEventListener('click', () => {
        navMenu.classList.toggle('active');
        const isExpanded = navMenu.classList.contains('active');

        mobileBtn.setAttribute('aria-expanded', isExpanded);
        if (mobileBtnIconUse) {
            mobileBtnIconUse.setAttribute('href', isExpanded ? '#x' : '#menu');
        }
    });

    navLinks.forEach(link => {
        link.addEventListener('click', () => {
            navMenu.classList.remove('active');
            mobileBtn.setAttribute('aria-expanded', 'false');
            if (mobileBtnIconUse) {
                mobileBtnIconUse.setAttribute('href', '#menu');
            }
        });
    });
}

// SCROLL REVEAL
const revealElements = document.querySelectorAll('.service-card, .section-title, .about-text, .gallery-item, .contact-container');
revealElements.forEach(el => el.classList.add('reveal'));

const revealObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
        if (entry.isIntersecting) { 
            requestAnimationFrame(() => {
                entry.target.classList.add('active');
            });
            revealObserver.unobserve(entry.target); 
        }
    });
}, { 
    threshold: 0.1,
    rootMargin: '0px 0px -50px 0px'
});

revealElements.forEach(el => revealObserver.observe(el));

// INSTAGRAM FEED
// Montado só com APIs do DOM (sem innerHTML com dados externos) e carregado
// apenas quando a seção se aproxima da tela, para não competir com o LCP.
const INSTAGRAM_PROFILE_URL = 'https://www.instagram.com/ledansecoreografias';
const SVG_NS = 'http://www.w3.org/2000/svg';

// Aceita só URLs https; qualquer outra coisa (javascript:, data:, http:) é descartada.
const safeHttpsUrl = (value) => {
    try {
        const url = new URL(value);
        return url.protocol === 'https:' ? url.href : null;
    } catch {
        return null;
    }
};

const createPlayIcon = () => {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'icon insta-play-icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', '#play');
    svg.appendChild(use);
    return svg;
};

const renderInstagramPost = (post) => {
    const mediaUrl = safeHttpsUrl(post.media_url);
    const permalink = safeHttpsUrl(post.permalink) || INSTAGRAM_PROFILE_URL;
    if (!mediaUrl) return null;

    const caption = typeof post.caption === 'string' ? post.caption.trim() : '';
    const label = caption ? caption.slice(0, 80) : 'Publicação da LeDanse no Instagram';

    const link = document.createElement('a');
    link.className = 'insta-item reveal';
    link.href = permalink;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', `${label} (abre o Instagram)`);

    if (post.media_type === 'VIDEO') {
        const video = document.createElement('video');
        video.className = 'insta-video';
        video.src = mediaUrl;
        const poster = safeHttpsUrl(post.thumbnail_url);
        if (poster) video.poster = poster;
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.preload = 'none';
        video.setAttribute('aria-hidden', 'true');
        link.addEventListener('mouseenter', () => { video.play().catch(() => {}); });
        link.addEventListener('mouseleave', () => video.pause());
        link.append(video, createPlayIcon());
    } else {
        const img = document.createElement('img');
        img.src = mediaUrl;
        img.alt = label;
        img.loading = 'lazy';
        img.decoding = 'async';
        link.appendChild(img);
    }
    return link;
};

const renderInstagramFallback = (container) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'insta-fallback';
    const text = document.createElement('p');
    text.textContent = 'Veja nossas coreografias mais recentes direto no Instagram.';
    const link = document.createElement('a');
    link.href = INSTAGRAM_PROFILE_URL;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.className = 'btn-service';
    link.textContent = 'Ver Instagram';
    wrapper.append(text, link);
    container.replaceChildren(wrapper);
};

const loadInstagramFeed = (container) => {
    container.replaceChildren(...Array.from({ length: 6 }, () => {
        const placeholder = document.createElement('div');
        placeholder.className = 'skeleton insta-item';
        return placeholder;
    }));

    fetch('/api/instagram', { signal: AbortSignal.timeout(10000) })
        .then(res => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
        .then(({ data } = {}) => {
            const posts = Array.isArray(data)
                ? data.slice(0, 6).map(renderInstagramPost).filter(Boolean)
                : [];
            if (!posts.length) {
                renderInstagramFallback(container);
                return;
            }
            container.replaceChildren(...posts);
            posts.forEach(el => revealObserver.observe(el));
        })
        .catch((err) => {
            console.warn('Feed do Instagram indisponível:', err);
            renderInstagramFallback(container);
        })
        .finally(() => container.setAttribute('aria-busy', 'false'));
};

const instagramContainer = document.getElementById('insta-feed');
if (instagramContainer) {
    if ('IntersectionObserver' in window) {
        const feedObserver = new IntersectionObserver((entries, observer) => {
            if (entries.some(entry => entry.isIntersecting)) {
                observer.disconnect();
                loadInstagramFeed(instagramContainer);
            }
        }, { rootMargin: '600px 0px' });
        feedObserver.observe(instagramContainer);
    } else {
        loadInstagramFeed(instagramContainer);
    }
}

// PARALLAX HERO
const heroContent = document.querySelector('.hero-content');
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isMobile = window.innerWidth <= 768;

if (heroContent && !prefersReducedMotion && !isMobile) {
    const updateParallax = onFrame(() => {
        const scroll = window.scrollY;
        if (scroll < window.innerHeight) {
            heroContent.style.transform = `translate3d(0, ${scroll * 0.4}px, 0)`;
            heroContent.style.opacity = Math.max(0, 1 - (scroll / 600));
        }
    });

    window.addEventListener('scroll', updateParallax, { passive: true });
}

// SCROLL EFFECTS (HEADER & TOP BUTTON)
const header = document.querySelector('.header');
const scrollTopBtn = document.createElement('button');
scrollTopBtn.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#arrow-up"></use></svg>';
scrollTopBtn.className = 'scroll-top-btn';
scrollTopBtn.ariaLabel = "Voltar ao topo";
document.body.appendChild(scrollTopBtn);

const handleScrollEffects = onFrame(() => {
    const currentScroll = window.scrollY;
    if (header) header.classList.toggle('scrolled', currentScroll > 50);
    scrollTopBtn.classList.toggle('visible', currentScroll > 300);
});

window.addEventListener('scroll', handleScrollEffects, { passive: true });

scrollTopBtn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
});

// EFEITO DE DIGITAÇÃO (HERO)
// O texto do H1 já vem no HTML (bom para SEO, leitores de tela e sem JS);
// aqui ele só é "redigitado" visualmente. Com movimento reduzido, aparece direto.
const TYPING_SPEED_MS = 50;

const typeWriter = (element) => new Promise((resolve) => {
    const text = element.textContent;
    element.textContent = '';
    element.classList.add('typing-started');
    let i = 0;
    const type = () => {
        if (i < text.length) {
            element.textContent += text.charAt(i);
            i++;
            setTimeout(type, TYPING_SPEED_MS);
        } else {
            resolve();
        }
    };
    type();
});

const startTypingAnimation = async () => {
    const targets = Array.from(document.querySelectorAll('[data-typewriter]'));
    if (prefersReducedMotion) {
        targets.forEach(el => el.classList.add('typing-started'));
        return;
    }
    for (const el of targets) {
        await typeWriter(el);
    }
};

startTypingAnimation();

// BOTÃO VEJA MAIS / VER MENOS
const btnLoadMore = document.getElementById('btn-load-more');
const btnShowLess = document.getElementById('btn-show-less');

if (btnLoadMore && btnShowLess) {
    btnLoadMore.addEventListener('click', () => {
        const hiddenItems = document.querySelectorAll('.gallery-item.hidden');
        
        requestAnimationFrame(() => {
            hiddenItems.forEach((item, index) => {
                item.classList.remove('hidden');
                
                setTimeout(() => {
                    requestAnimationFrame(() => {
                        item.classList.add('fade-in');
                        if (typeof revealObserver !== 'undefined') {
                            revealObserver.observe(item);
                        }
                    });
                }, index * 50);
            });
        });

        btnLoadMore.style.display = 'none';
        btnShowLess.style.display = 'inline-block';
    });

    btnShowLess.addEventListener('click', () => {
        const extraItems = document.querySelectorAll('.gallery-item.extra-item');
        
        extraItems.forEach(item => {
            item.classList.add('hidden');
            item.classList.remove('fade-in');
            item.classList.remove('active');
        });

        btnShowLess.style.display = 'none';
        btnLoadMore.style.display = 'inline-block';

        const gallerySection = document.getElementById('galeria');
        if (gallerySection) {
            gallerySection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    });
}

// SISTEMA MODAL (SAIBA MAIS - SERVICE)
document.querySelectorAll('.btn-learn-more').forEach(btn => {
    btn.addEventListener('click', (e) => {
        const modalId = btn.getAttribute('data-modal');
        const modal = document.getElementById(modalId);
        if (modal) {
            modal.classList.add('active');
            document.body.style.overflow = 'hidden';
        }
    });
});

const closeAllModals = () => {
    document.querySelectorAll('.service-modal').forEach(modal => {
        modal.classList.remove('active');
    });
    document.body.style.overflow = 'auto';
};

document.querySelectorAll('.close-modal').forEach(btn => {
    btn.addEventListener('click', closeAllModals);
});

document.querySelectorAll('.btn-modal-cta').forEach(btn => {
    btn.addEventListener('click', closeAllModals);
});

document.querySelectorAll('.service-modal').forEach(modal => {
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeAllModals();
        }
    });
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        closeAllModals();
    }
});

// LGPD COOKIE CONSENT
const cookieBanner = document.getElementById('cookie-banner');
const acceptBtn = document.getElementById('accept-cookies');
const rejectBtn = document.getElementById('reject-cookies');

const COOKIE_PREF_KEY = 'ledanse_cookie_preference';

// localStorage pode lançar exceção (armazenamento bloqueado pelo navegador).
// Nesse caso a escolha só vale para a visita atual.
const readCookiePreference = () => {
    try {
        return localStorage.getItem(COOKIE_PREF_KEY);
    } catch {
        return null;
    }
};

const saveCookiePreference = (value) => {
    try {
        localStorage.setItem(COOKIE_PREF_KEY, value);
    } catch {
        // Sem armazenamento: a preferência vale só nesta visita.
    }
};

// Só a análise é liberada ao aceitar; os tipos de anúncio continuam negados.
const grantAnalytics = () => {
    if (typeof window.gtag === 'function') {
        window.gtag('consent', 'update', { 'analytics_storage': 'granted' });
    }
};

const hideCookieBanner = () => cookieBanner?.classList.remove('show');

const cookiePreference = readCookiePreference();

if (!cookiePreference) {
    if (cookieBanner) setTimeout(() => cookieBanner.classList.add('show'), 500);
} else if (cookiePreference === 'accepted') {
    grantAnalytics();
}

acceptBtn?.addEventListener('click', () => {
    saveCookiePreference('accepted');
    hideCookieBanner();
    grantAnalytics();
});

rejectBtn?.addEventListener('click', () => {
    saveCookiePreference('rejected');
    hideCookieBanner();
});