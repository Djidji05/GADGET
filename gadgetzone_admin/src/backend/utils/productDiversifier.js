/**
 * Génère une graine (seed) déterministe qui change périodiquement
 * (par défaut toutes les 6 heures : 4 rotations par jour).
 * Garantit un ordre stable pendant toute la navigation (pagination/scroll infini
 * sans doublons) tout en renouvelant automatiquement la vitrine au fil de la journée
 * et d'un jour à l'autre.
 */
export function getRotationSeed(intervalHours = 6) {
    const now = new Date();
    const yyyy = now.getUTCFullYear();
    const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(now.getUTCDate()).padStart(2, '0');
    const slot = Math.floor(now.getUTCHours() / Math.max(1, intervalHours));
    return `${yyyy}-${mm}-${dd}-${slot}`;
}

/**
 * Hash déterministe FNV-1a (32-bit unsigned) pour trier de façon reproductible
 * à partir d'une graine temporelle.
 */
export function seededHash(input) {
    const str = String(input);
    let hash = 2166136261;
    for (let i = 0; i < str.length; i++) {
        hash ^= str.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

/**
 * Diversifie une liste de produits afin d'éviter d'afficher plusieurs produits
 * de la même catégorie groupés à la suite, avec rotation périodique optionnelle.
 *
 * Algorithme Round-Robin par catégorie :
 * - Si `seed` est fourni, fait tourner l'ordre des catégories selon la graine
 *   tout en gardant les catégories contenant des produits sponsorisés en tête.
 * - Alterne 1 produit de chaque catégorie avant de passer au 2e produit de chaque catégorie.
 */
export function diversifyByCategory(products = [], seed = null) {
    if (!Array.isArray(products) || products.length <= 2) {
        return products;
    }

    const buckets = new Map();
    const bucketOrder = [];

    for (const product of products) {
        const key = product.category_id ?? product.category?.id ?? `uncategorized-${product.id}`;
        if (!buckets.has(key)) {
            buckets.set(key, []);
            bucketOrder.push(key);
        }
        buckets.get(key).push(product);
    }

    // Si tous les produits sont dans une seule catégorie, rien à alterner
    if (bucketOrder.length <= 1) {
        return products;
    }

    // Rotation déterministe de l'ordre des catégories (les catégories sponsorisées restent prioritaires)
    if (seed) {
        bucketOrder.sort((a, b) => {
            const aSponsored = buckets.get(a).some(p => p.is_sponsored) ? 1 : 0;
            const bSponsored = buckets.get(b).some(p => p.is_sponsored) ? 1 : 0;
            if (aSponsored !== bSponsored) return bSponsored - aSponsored;
            return seededHash(`${seed}:cat:${a}`) - seededHash(`${seed}:cat:${b}`);
        });
    }

    const result = [];
    let remaining = products.length;
    let round = 0;

    while (remaining > 0) {
        let pickedInRound = false;
        for (const key of bucketOrder) {
            const list = buckets.get(key);
            if (round < list.length) {
                result.push(list[round]);
                remaining--;
                pickedInRound = true;
            }
        }
        if (!pickedInRound) break;
        round++;
    }

    return result;
}
