import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { settingsService } from '@/services/api';
import i18n from '@/i18n';

export const useSettingsStore = defineStore('settings', () => {
    const general = ref({
        site_name: 'Panyem',
        site_logo: '',
        site_url: '',
        contact_email: '',
        site_description: '',
        timezone: 'America/Port-au-Prince',
        currency: 'HTG',
        language: 'fr',
        maintenance_mode: 'false'
    });

    const loading = ref(false);

    const fetchGeneralSettings = async () => {
        try {
            loading.value = true;
            const data = await settingsService.get('general');
            const savedLanguage = localStorage.getItem('userLanguage');

            general.value = {
                site_name: data.site_name || 'Panyem',
                site_logo: data.site_logo || '',
                site_url: data.site_url || '',
                contact_email: data.contact_email || '',
                site_description: data.site_description || '',
                timezone: data.timezone || 'America/Port-au-Prince',
                currency: data.currency || 'HTG',
                language: savedLanguage || data.language || 'fr',
                maintenance_mode: String(data.maintenance_mode || 'false')
            };

            // Sync with i18n
            if (general.value.language) {
                const { locale } = i18n.global;
                locale.value = general.value.language as any;
            }
        } catch (error) {
            console.error('Error fetching general settings for store:', error);
        } finally {
            loading.value = false;
        }
    };

    const getImageUrl = (path: string) => {
        if (!path) return '';
        const defaultApi = typeof window !== 'undefined'
            ? (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
                ? 'http://localhost:3001/api'
                : `${window.location.origin}/api`)
            : '/api';
        const baseUrl = (import.meta.env.VITE_API_URL || defaultApi).replace(/\/api(\/v1)?\/?$/, '');
        if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(path)) {
            return path.replace(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i, baseUrl);
        }
        if (path.startsWith('http://') || path.startsWith('https://')) return path;
        return `${baseUrl}/${path.replace(/^\/+/, '')}`;
    };

    const logoUrl = computed(() => {
        if (general.value.site_logo) {
            return getImageUrl(general.value.site_logo);
        }
        return '/images/logo/logo-panyem.png'; // Default fallback
    });

    const logoIconUrl = computed(() => {
        // Currently we don't have a specific icon upload, so we fallback to the default
        return '/images/logo/logo-panyem.png';
    });

    return {
        general,
        loading,
        fetchGeneralSettings,
        logoUrl,
        logoIconUrl
    };
});
