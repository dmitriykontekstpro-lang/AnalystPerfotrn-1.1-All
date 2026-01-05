class Logger {
    constructor() {
        this.logContent = null;
        this.autoScroll = true;
    }

    init(logContentElement, autoScrollCheckbox) {
        this.logContent = logContentElement;
        if (autoScrollCheckbox) {
            autoScrollCheckbox.addEventListener('change', (e) => {
                this.autoScroll = e.target.checked;
            });
        }
    }

    log(message, type = 'info') {
        const timestamp = new Date().toLocaleTimeString('ru-RU');

        // Console log with debug details
        console.log(`[${timestamp}] [${type.toUpperCase()}] ${message}`);

        if (this.logContent) {
            const entry = document.createElement('div');
            entry.className = `log-entry log-${type}`;

            const timeSpan = document.createElement('span');
            timeSpan.className = 'log-time';
            timeSpan.textContent = timestamp;

            const messageSpan = document.createElement('span');
            messageSpan.className = 'log-message';
            messageSpan.textContent = message;

            entry.appendChild(timeSpan);
            entry.appendChild(messageSpan);

            this.logContent.appendChild(entry);

            if (this.autoScroll) {
                this.logContent.scrollTop = this.logContent.scrollHeight;
            }
        }
    }

    info(message) {
        this.log(message, 'info');
    }

    success(message) {
        this.log(message, 'success');
    }

    warning(message) {
        this.log(message, 'warning');
    }

    error(message) {
        this.log(message, 'error');
    }

    debug(message, data = null) {
        if (data) {
            console.log(`[DEBUG] ${message}`, data);
            this.log(`${message} (см. консоль для деталей)`, 'debug');
        } else {
            console.log(`[DEBUG] ${message}`);
            this.log(message, 'debug');
        }
    }

    clear() {
        if (this.logContent) {
            this.logContent.innerHTML = '';
            this.info('Лог очищен');
        }
    }
}

module.exports = Logger;
