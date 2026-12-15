import './style.css'

// CONFIGURAÇÃO E ENV
// O envio de e-mail acontece no servidor (/api/contact), junto com a validação
// do reCAPTCHA. Nenhuma credencial do EmailJS fica no bundle do navegador.
const RECAPTCHA_SITE_KEY = import.meta.env.VITE_RECAPTCHA_SITE_KEY;

// sweetalert2 só é baixado quando o usuário envia o formulário.
// Se o import falhar (ex.: chunk removido por um deploy novo), a promise é
// descartada para que a próxima tentativa baixe de novo.
let swalPromise = null;
const getSwal = () => {
    if (!swalPromise) {
        swalPromise = import('sweetalert2')
            .then(mod => mod.default)
            .catch(err => {
                swalPromise = null;
                throw err;
            });
    }
    return swalPromise;
};

// INJEÇÃO DINÂMICA reCAPTCHA
// Retorna uma promise que resolve quando o grecaptcha está pronto, para que o
// envio do formulário espere o script em vez de falhar se ele ainda não carregou.
let recaptchaPromise = null;
const loadRecaptcha = () => {
    if (recaptchaPromise) return recaptchaPromise;
    recaptchaPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = `https://www.google.com/recaptcha/api.js?render=${RECAPTCHA_SITE_KEY}`;
        script.async = true;
        script.onload = () => window.grecaptcha.ready(() => resolve(window.grecaptcha));
        script.onerror = () => {
            recaptchaPromise = null;
            script.remove();
            reject(new Error('recaptcha_load_failed'));
        };
        document.head.appendChild(script);
    });
    // Evita "unhandled rejection" quando o carregamento é disparado por scroll.
    recaptchaPromise.catch(() => {});
    return recaptchaPromise;
};

const preloadRecaptcha = () => { loadRecaptcha(); };
['scroll', 'touchstart', 'mousemove'].forEach(event => {
    window.addEventListener(event, preloadRecaptcha, { once: true, passive: true });
});

// UTILITÁRIOS DE PERFORMANCE
const debounce = (func, wait) => {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
};

const throttle = (func, limit) => {
    let inThrottle;
    return function(...args) {
        if (!inThrottle) {
            func.apply(this, args);
            inThrottle = true;
            setTimeout(() => inThrottle = false, limit);
        }
    };
};

let ticking = false;
const requestTick = (callback) => {
    if (!ticking) {
        requestAnimationFrame(() => {
            callback();
            ticking = false;
        });
        ticking = true;
    }
};

const phoneInput = document.getElementById('telefone');
if (phoneInput) {
    phoneInput.addEventListener('input', (e) => {
        let value = e.target.value.replace(/\D/g, ""); 
        if (value.length > 11) value = value.slice(0, 11);
        
        value = value.replace(/^(\d{2})(\d)/g, "($1) $2");
        
        if (value.length <= 13) {
            value = value.replace(/(\d{4})(\d{1,4})$/, "$1-$2");
        } else {
            value = value.replace(/(\d{5})(\d{1,4})$/, "$1-$2");
        }
        
        e.target.value = value;
    });
}

// VIDEO AUTOPLAY
const heroVideo = document.querySelector('.hero-video');
if (heroVideo && heroVideo.tagName === 'VIDEO') {
    const playVideo = () => {
        if (heroVideo.paused) {
            heroVideo.play().catch(e => console.log("Autoplay bloqueado:", e));
        }
    };
    window.addEventListener('load', playVideo);
    document.addEventListener('touchstart', function onFirstTouch() {
        playVideo();
        document.removeEventListener('touchstart', onFirstTouch);
    }, { passive: true });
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
    } else if (field.type === 'tel' && field.value.replace(/\D/g, '').length < 10) {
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

// FORMULÁRIO COM SWEETALERT E GA4
const contactForm = document.getElementById('contactForm');
if (contactForm) {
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

        // Baixa o SweetAlert2 em paralelo com o captcha/envio.
        const swalReady = getSwal();
        swalReady.catch(() => {});

        try {
            btn.textContent = 'Enviando...';
            btn.disabled = true;

            let token;
            try {
                const grecaptcha = await loadRecaptcha();
                token = await grecaptcha.execute(RECAPTCHA_SITE_KEY, { action: 'submit' });
            } catch {
                throw new Error('Não foi possível carregar a verificação de segurança. Verifique se algum bloqueador de anúncios está ativo, recarregue a página ou fale conosco pelo WhatsApp.');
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
                response = await fetch('/api/contact', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ token, ...templateParams })
                });
            } catch {
                throw new Error('Sem conexão com o servidor. Verifique sua internet e tente novamente.');
            }

            // A resposta pode não ser JSON (ex.: página de erro 504 da Vercel).
            const result = await response.json().catch(() => ({}));

            if (!response.ok || !result.success) {
                throw new Error(result.error || 'Não foi possível enviar sua mensagem no momento. Tente novamente ou fale conosco pelo WhatsApp.');
            }

            const Swal = await swalReady;
            Swal.fire({
                title: 'Mensagem Enviada!',
                text: 'Entraremos em contato em breve para conversar sobre o seu evento.',
                icon: 'success',
                confirmButtonColor: '#F9A5CB',
                background: '#161925',
                color: '#fff'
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
            const Swal = await swalReady.catch(() => null);
            if (Swal) {
                Swal.fire({
                    title: 'Ops! Algo deu errado.',
                    text: error.message || 'Não foi possível enviar sua mensagem no momento.',
                    icon: 'error',
                    confirmButtonColor: '#F9A5CB',
                    background: '#161925',
                    color: '#fff'
                });
            } else {
                alert(error.message || 'Não foi possível enviar sua mensagem no momento.');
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
        window.open('https://wa.me/5551999598622', '_blank');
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
const instagramContainer = document.getElementById('insta-feed');
if (instagramContainer) {
    instagramContainer.innerHTML = Array(6).fill('<div class="skeleton insta-item"></div>').join('');
    
    fetch('/api/instagram') 
        .then(res => res.json())
        .then(data => {
            instagramContainer.innerHTML = '';
            
            if (data.data) {
                const fragment = document.createDocumentFragment();
                
                data.data.slice(0, 6).forEach(post => {
                    const div = document.createElement('div');
                    div.className = 'insta-item reveal';
                    
                    if (post.media_type === 'VIDEO') {
                        div.innerHTML = `
                            <video 
                                poster="${post.thumbnail_url}" 
                                src="${post.media_url}" 
                                muted 
                                loop 
                                playsinline 
                                preload="none" 
                                class="insta-video"
                                onmouseover="this.play()" 
                                onmouseout="this.pause()"
                            ></video>
                            <svg class="icon" aria-hidden="true" style="position:absolute; top:50%; left:50%; transform:translate(-50%,-50%); width:2rem; height:2rem; color:white; opacity:0.7; pointer-events:none;"><use href="#play"></use></svg>
                        `;
                    } else {
                        const img = document.createElement('img');
                        img.src = post.media_url;
                        img.alt = post.caption ? post.caption.slice(0, 80) : 'Instagram LeDanse';
                        img.loading = "lazy";
                        img.decoding = "async";
                        
                        div.appendChild(img);
                    }
                    
                    div.addEventListener('click', () => window.open(post.permalink, '_blank'));
                    fragment.appendChild(div);
                });
                
                instagramContainer.appendChild(fragment);
                requestAnimationFrame(() => {
                    document.querySelectorAll('#insta-feed .insta-item').forEach(el => {
                        revealObserver.observe(el); 
                    });
                });
            }
        })
        .catch((err) => {
            console.error(err);
            instagramContainer.innerHTML = '<div style="text-align:center;padding:20px"><a href="https://instagram.com/ledansecoreografias" target="_blank" class="btn-service">Ver Instagram</a></div>';
        });
}

// PARALLAX HERO
const heroContent = document.querySelector('.hero-content');
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isMobile = window.innerWidth <= 768;

if (heroContent && !prefersReducedMotion && !isMobile) {
    const updateParallax = throttle(() => {
        requestTick(() => {
            const scroll = window.scrollY;
            if (scroll < window.innerHeight) {
                heroContent.style.transform = `translate3d(0, ${scroll * 0.4}px, 0)`;
                heroContent.style.opacity = Math.max(0, 1 - (scroll / 600));
            }
        });
    }, 16);

    document.addEventListener('scroll', updateParallax, { passive: true });
}

// SCROLL EFFECTS (HEADER & TOP BUTTON)
const header = document.querySelector('.header');
const scrollTopBtn = document.createElement('button');
scrollTopBtn.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#arrow-up"></use></svg>';
scrollTopBtn.className = 'scroll-top-btn';
scrollTopBtn.ariaLabel = "Voltar ao topo";
document.body.appendChild(scrollTopBtn);

const handleScrollEffects = throttle(() => {
    requestTick(() => {
        const currentScroll = window.scrollY;
        
        if (header) {
            if (currentScroll > 50) {
                header.classList.add('scrolled');
            } else {
                header.classList.remove('scrolled');
            }
        }

        if (currentScroll > 300) {
            scrollTopBtn.classList.add('visible');
        } else {
            scrollTopBtn.classList.remove('visible');
        }
    });
}, 100);

window.addEventListener('scroll', handleScrollEffects, { passive: true });

scrollTopBtn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
});

// EFEITO DE DIGITAÇÃO (HERO)
document.addEventListener("DOMContentLoaded", () => {
    const textTitle1 = "Tornando seu evento";
    const textTitle2 = "ainda mais especial!";
    
    const typingSpeed = 50;

    const typeWriter = (elementId, text, speed) => {
        return new Promise((resolve) => {
            const element = document.getElementById(elementId);
            if (!element) return resolve();
            
            element.innerHTML = "";
            let i = 0;

            function type() {
                if (i < text.length) {
                    element.innerHTML += text.charAt(i);
                    i++;
                    setTimeout(type, speed);
                } else {
                    resolve();
                }
            }
            type();
        });
    };

    const startAnimation = async () => {
        await typeWriter("type-title-1", textTitle1, typingSpeed);
        await typeWriter("type-title-2", textTitle2, typingSpeed);
    };

    startAnimation();
});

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

const cookiePreference = localStorage.getItem('ledanse_cookie_preference');

if (!cookiePreference) {
    setTimeout(() => {
        cookieBanner.classList.add('show');
    }, 500);
} else if (cookiePreference === 'accepted') {
    if (typeof window.gtag === 'function') {
        window.gtag('consent', 'update', {
            'analytics_storage': 'granted'
        });
    }
}

if (acceptBtn) {
    acceptBtn.addEventListener('click', () => {
        localStorage.setItem('ledanse_cookie_preference', 'accepted');
        cookieBanner.classList.remove('show');
        
        if (typeof window.gtag === 'function') {
            window.gtag('consent', 'update', {
                'analytics_storage': 'granted'
            });
        }
    });
}

if (rejectBtn) {
    rejectBtn.addEventListener('click', () => {
        localStorage.setItem('ledanse_cookie_preference', 'rejected');
        cookieBanner.classList.remove('show');
    });
}