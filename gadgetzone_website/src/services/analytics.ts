export const analyticsService = {
  injectScripts() {
    const gaId = import.meta.env.VITE_GA_ID;
    const fbPixelId = import.meta.env.VITE_FB_PIXEL_ID;

    console.log('Analytics IDs:', { gaId, fbPixelId });

    if (gaId) {
      this.injectGA(gaId);
    }

    if (fbPixelId) {
      this.injectFBPixel(fbPixelId);
    }
  },

  injectGA(id: string) {
    if (!/^(G|UA|AW|DC)-[A-Z0-9-]+$/i.test(id) || document.getElementById('ga-script')) return;

    const script1 = document.createElement('script');
    script1.async = true;
    script1.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
    script1.id = 'ga-script';
    document.head.appendChild(script1);

    const script2 = document.createElement('script');
    script2.textContent = `
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      gtag('js', new Date());
      gtag('config', ${JSON.stringify(id)});
    `;
    document.head.appendChild(script2);
  },

  injectFBPixel(id: string) {
    if (!/^\d+$/.test(id) || document.getElementById('fb-pixel-script')) return;

    const script = document.createElement('script');
    script.id = 'fb-pixel-script';
    script.textContent = `
      !function(f,b,e,v,n,t,s)
      {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
      n.callMethod.apply(n,arguments):n.queue.push(arguments)};
      if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
      n.queue=[];t=b.createElement(e);t.async=!0;
      t.src=v;s=b.getElementsByTagName(e)[0];
      s.parentNode.insertBefore(t,s)}(window, document,'script',
      'https://connect.facebook.net/en_US/fbevents.js');
      fbq('init', ${JSON.stringify(id)});
      fbq('track', 'PageView');
    `;
    document.head.appendChild(script);

    const noscript = document.createElement('noscript');
    const img = document.createElement('img');
    img.height = 1;
    img.width = 1;
    img.style.display = 'none';
    img.src = `https://www.facebook.com/tr?id=${encodeURIComponent(id)}&ev=PageView&noscript=1`;
    noscript.appendChild(img);
    document.body.appendChild(noscript);
  },

  trackEvent(name: string, params: object = {}) {
    if (typeof window !== 'undefined') {
      if (window.gtag) {
        window.gtag('event', name, params);
      }
      if (window.fbq) {
        window.fbq('track', name, params);
      }
    }
  }
};

declare global {
  interface Window {
    gtag: any;
    fbq: any;
    dataLayer: any[];
  }
}
