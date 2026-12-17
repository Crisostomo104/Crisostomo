function withRecoveryTimeout(operation, cancellation) {
    const timeout = AbortSignal.timeout(8000);
    const signal = cancellation ? AbortSignal.any([timeout, cancellation]) : timeout;
    return operation(signal).catch(error => {
        if (signal.aborted) throw signal.reason;
        throw error;
    });
}

const connectionStatus = document.getElementById('connectionStatus');

function showConnectionStatus() {
    if (connectionStatus) {
        connectionStatus.textContent = navigator.onLine ? '' : 'You’re offline. Some features need internet.';
    }
}

window.addEventListener('offline', showConnectionStatus);
window.addEventListener('online', showConnectionStatus);
showConnectionStatus();

if (window.isSecureContext && location.protocol.startsWith('http') && 'serviceWorker' in navigator) {
    const worker = new URL('sw.js', document.currentScript.src);
    navigator.serviceWorker.register(worker).catch(error => {
        console.warn('Offline page could not be registered:', error);
    });
}
