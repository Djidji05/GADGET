/**
 * Diversifie une liste de produits triés par pertinence afin d'éviter
 * d'afficher plusieurs produits de la même catégorie groupés à la suite.
 *
 * Algorithme Round-Robin par catégorie :
 * - Préserve le classement relatif au sein de chaque catégorie
 * - Préserve la priorité des catégories (la catégorie du produit #1 reste #1)
 * - Alterne 1 produit de chaque catégorie avant de revenir au 2e produit de chaque catégorie
 */
export function diversifyByCategory(products = []) {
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

    // Si tous les produits sont dans une seule catégorie, rien à mélanger
    if (bucketOrder.length <= 1) {
        return products;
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
