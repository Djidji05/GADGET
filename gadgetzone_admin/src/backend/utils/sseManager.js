/**
 * SSE Manager — Gestionnaire de connexions Server-Sent Events
 * Permet de pousser des notifications en temps réel aux utilisateurs connectés.
 */

// Map String(userId) -> Set of Response objects (un user peut avoir plusieurs onglets, max 5)
const connections = new Map();
const MAX_CONNECTIONS_PER_USER = 5;

const normalizeKey = (userId) => String(userId);

/**
 * Enregistrer une connexion SSE pour un utilisateur
 */
export const addConnection = (userId, res) => {
    const key = normalizeKey(userId);
    if (!connections.has(key)) {
        connections.set(key, new Set());
    }
    const userConnections = connections.get(key);
    // Fermer la plus ancienne connexion si la limite est dépassée (anti-DoS FD)
    while (userConnections.size >= MAX_CONNECTIONS_PER_USER) {
        const oldest = userConnections.values().next().value;
        if (!oldest) break;
        userConnections.delete(oldest);
        try { oldest.end(); } catch {}
    }
    userConnections.add(res);
    console.log(`📡 SSE: User ${key} connected (${userConnections.size} tab(s))`);
};

/**
 * Supprimer une connexion quand le client se déconnecte
 */
export const removeConnection = (userId, res) => {
    const key = normalizeKey(userId);
    const userConnections = connections.get(key);
    if (userConnections) {
        userConnections.delete(res);
        if (userConnections.size === 0) {
            connections.delete(key);
        }
    }
};

/**
 * Envoyer un événement à un utilisateur spécifique
 * @param {number|string} userId - ID de l'utilisateur cible
 * @param {string} event - Nom de l'événement (ex: 'new_order', 'trust_score_updated')
 * @param {object} data - Données à envoyer
 */
export const sendToUser = (userId, event, data) => {
    const key = normalizeKey(userId);
    const userConnections = connections.get(key);
    if (!userConnections || userConnections.size === 0) return;

    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    const toRemove = [];

    for (const res of userConnections) {
        try {
            res.write(payload);
        } catch (err) {
            // La connexion est morte — nettoyer
            toRemove.push(res);
        }
    }

    toRemove.forEach(res => userConnections.delete(res));
    if (userConnections.size === 0) connections.delete(key);
};

/**
 * Envoyer un heartbeat à toutes les connexions pour les garder vivantes
 */
export const broadcastHeartbeat = () => {
    const ping = `: heartbeat\n\n`;
    const dead = [];

    for (const [userId, userConnections] of connections) {
        for (const res of userConnections) {
            try {
                res.write(ping);
            } catch {
                dead.push([userId, res]);
            }
        }
    }

    dead.forEach(([userId, res]) => removeConnection(userId, res));
};

// Heartbeat toutes les 30 secondes (.unref() pour ne pas bloquer l'arrêt du processus / tests)
const heartbeatTimer = setInterval(broadcastHeartbeat, 30_000);
if (typeof heartbeatTimer.unref === 'function') {
    heartbeatTimer.unref();
}

export default { addConnection, removeConnection, sendToUser, broadcastHeartbeat };
