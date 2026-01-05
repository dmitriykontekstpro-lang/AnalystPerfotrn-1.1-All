class DataProcessor {
    constructor(config, logger) {
        this.config = config;
        this.logger = logger;
    }

    /**
     * Определяет роль отправителя
     */
    determineRole(message) {
        const fields = this.config.supabase.fields;

        // Собираем полное имя из firstName и lastName
        const firstName = message[fields.senderFirstName] || '';
        const lastName = message[fields.senderLastName] || '';
        const username = message[fields.senderUsername] || '';
        const senderName = `${firstName} ${lastName}`.trim() || username;

        const isForwarded = message[fields.isForwarded] === true;
        const forwardedFromName = message[fields.forwardedFromName] || '';
        const forwardedFromUsername = message[fields.forwardedFromUsername] || '';
        const forwardedFrom = forwardedFromName || forwardedFromUsername;

        // Определяем базовую роль по имени отправителя
        let baseRole = 'unknown';

        if (senderName.includes('Семенов') || username.includes('Семенов')) {
            baseRole = 'Руководитель';
        } else if (senderName.includes('Сытай') || username.includes('Сытай')) {
            baseRole = 'Работник';
        } else if (senderName || username) {
            baseRole = 'user';
        }

        // Если сообщение переслано, добавляем информацию о пересылке
        if (isForwarded && forwardedFrom) {
            let forwardedRole = 'unknown';

            // Определяем роль того, от кого переслано
            if (forwardedFrom.includes('Семенов')) {
                forwardedRole = 'Руководитель';
            } else if (forwardedFrom.includes('Сытай')) {
                forwardedRole = 'Работник';
            } else {
                forwardedRole = 'user';
            }

            return `${baseRole} (переслал от: ${forwardedRole} - ${forwardedFrom})`;
        }

        return baseRole;
    }

    /**
     * Собирает кластер сообщений за день
     */
    buildDailyCluster(messages, targetMessageIndex) {
        this.logger.info(`Построение дневного кластера для сообщения #${targetMessageIndex}`);

        const targetMessage = messages[targetMessageIndex];
        const fields = this.config.supabase.fields;

        if (!targetMessage) {
            this.logger.error('Целевое сообщение не найдено');
            return null;
        }

        const targetDate = new Date(targetMessage[fields.timestamp]);
        const targetDateStr = targetDate.toISOString().split('T')[0];

        this.logger.debug('Целевая дата:', { date: targetDateStr });

        // Находим все сообщения за этот день
        const dayMessages = messages.filter(msg => {
            const msgDate = new Date(msg[fields.timestamp]);
            const msgDateStr = msgDate.toISOString().split('T')[0];
            return msgDateStr === targetDateStr;
        });

        const cluster = {
            target_message_id: targetMessage[fields.id],
            date: targetDateStr,
            messages: dayMessages.map(msg => {
                // 1. Собираем Имя Отправителя
                const firstName = msg[fields.senderFirstName] || '';
                const lastName = msg[fields.senderLastName] || '';
                const username = msg[fields.senderUsername] || '';
                const fullName = `${firstName} ${lastName}`.trim() || username || 'Unknown';

                // 2. Вычисляем Роль
                const role = this.determineRole(msg);

                // 3. Достаем ссылки на файлы
                let attachedFiles = [];
                const rawMedia = msg[fields.mediaSource];
                if (rawMedia) {
                    try {
                        const mediaData = typeof rawMedia === 'string' ? JSON.parse(rawMedia) : rawMedia;
                        if (Array.isArray(mediaData)) {
                            attachedFiles = mediaData.map(m => m.file_path || m.url).filter(Boolean);
                        } else if (mediaData.file_path || mediaData.url) {
                            attachedFiles.push(mediaData.file_path || mediaData.url);
                        }
                    } catch (e) { }
                }

                // 4. Достаем ссылки из текста
                let textLinks = [];
                const rawLinks = msg[fields.extractedUrls];
                if (Array.isArray(rawLinks)) {
                    textLinks = rawLinks;
                } else if (typeof rawLinks === 'string') {
                    textLinks = rawLinks.split(',').map(s => s.trim());
                }

                return {
                    id: msg[fields.id],
                    text: msg[fields.messageText],
                    timestamp: msg[fields.timestamp],
                    sender: fullName,
                    role: role,
                    attached_files: attachedFiles,
                    text_links: textLinks,
                    is_target: msg[fields.id] === targetMessage[fields.id]
                };
            })
        };

        this.logger.debug(`Дневной кластер создан:`, {
            messageCount: cluster.messages.length,
            targetId: cluster.target_message_id
        });

        return cluster;
    }

    /**
     * Собирает кластер сообщений за неделю (Monday-Sunday)
     */
    buildWeeklyCluster(messages, targetMessageIndex) {
        this.logger.info(`Построение недельного кластера для сообщения #${targetMessageIndex}`);

        const targetMessage = messages[targetMessageIndex];
        const fields = this.config.supabase.fields;

        if (!targetMessage) {
            this.logger.error('Целевое сообщение не найдено');
            return null;
        }

        const targetDate = new Date(targetMessage[fields.timestamp]);

        // Находим понедельник недели
        const dayOfWeek = targetDate.getDay();
        const diff = dayOfWeek === 0 ? -6 : 1 - dayOfWeek; // Если воскресенье, то -6, иначе сдвиг до понедельника
        const monday = new Date(targetDate);
        monday.setDate(targetDate.getDate() + diff);
        monday.setHours(0, 0, 0, 0);

        // Находим воскресенье недели
        const sunday = new Date(monday);
        sunday.setDate(monday.getDate() + 6);
        sunday.setHours(23, 59, 59, 999);

        const weekStart = monday.toISOString().split('T')[0];
        const weekEnd = sunday.toISOString().split('T')[0];

        this.logger.debug('Неделя:', { start: weekStart, end: weekEnd });

        // Определяем день недели для целевого сообщения
        const daysOfWeek = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const targetDayOfWeek = daysOfWeek[targetDate.getDay()];

        // Находим все сообщения за эту неделю
        const weekMessages = messages.filter(msg => {
            const msgDate = new Date(msg[fields.timestamp]);
            return msgDate >= monday && msgDate <= sunday;
        });

        const cluster = {
            target_message_id: targetMessage[fields.id],
            week_start: weekStart,
            week_end: weekEnd,
            target_day: targetDayOfWeek,
            messages: weekMessages.map(msg => {
                const msgDate = new Date(msg[fields.timestamp]);

                // 1. Собираем Имя Отправителя
                const firstName = msg[fields.senderFirstName] || '';
                const lastName = msg[fields.senderLastName] || '';
                const username = msg[fields.senderUsername] || '';
                const fullName = `${firstName} ${lastName}`.trim() || username || 'Unknown';

                // 2. Вычисляем Роль (используем существующий метод)
                const role = this.determineRole(msg);

                // 3. Достаем ссылки на файлы (если есть)
                let attachedFiles = [];
                const rawMedia = msg[fields.mediaSource]; // document_metadata
                if (rawMedia) {
                    // Если это массив или объект, пытаемся достать file_path или url
                    // Обычно там лежит JSON
                    try {
                        const mediaData = typeof rawMedia === 'string' ? JSON.parse(rawMedia) : rawMedia;
                        if (Array.isArray(mediaData)) {
                            attachedFiles = mediaData.map(m => m.file_path || m.url).filter(Boolean);
                        } else if (mediaData.file_path || mediaData.url) {
                            attachedFiles.push(mediaData.file_path || mediaData.url);
                        }
                    } catch (e) { /* ignore json parse error */ }
                }

                // 4. Достаем ссылки из текста
                let textLinks = [];
                const rawLinks = msg[fields.extractedUrls];
                if (Array.isArray(rawLinks)) {
                    textLinks = rawLinks;
                } else if (typeof rawLinks === 'string') {
                    // Если вдруг строка "url1, url2"
                    textLinks = rawLinks.split(',').map(s => s.trim());
                }

                return {
                    id: msg[fields.id],
                    text: msg[fields.messageText],
                    timestamp: msg[fields.timestamp],
                    day_of_week: daysOfWeek[msgDate.getDay()],
                    sender: fullName,
                    role: role,
                    attached_files: attachedFiles,
                    text_links: textLinks,
                    is_target: msg[fields.id] === targetMessage[fields.id]
                };
            })
        };

        this.logger.debug(`Недельный кластер создан:`, {
            messageCount: cluster.messages.length,
            targetDay: targetDayOfWeek
        });

        return cluster;
    }

    /**
     * Определяет типы контента в сообщении
     */
    determineContentTypes(message) {
        const fields = this.config.supabase.fields;
        const types = [];

        // Проверка текста
        if (message[fields.messageText] && message[fields.messageText].trim().length > 0) {
            types.push('text');
        }

        // Проверка медиа из content_type поля
        const contentType = message[fields.contentType];
        if (contentType && contentType !== 'text') {
            if (contentType.includes('photo') || contentType.includes('image')) {
                types.push('image');
            } else if (contentType.includes('video')) {
                types.push('video');
            } else if (contentType.includes('document')) {
                types.push('document');
            } else if (contentType.includes('audio') || contentType.includes('voice')) {
                types.push('audio');
            }
        }

        // Проверка URL из extracted_urls массива
        const extractedUrls = message[fields.extractedUrls];
        if (extractedUrls && Array.isArray(extractedUrls) && extractedUrls.length > 0) {
            types.push('url');
        }

        const resultType = types.length > 0 ? types.join('+') : 'empty';

        this.logger.debug(`Типы контента для сообщения ${message[fields.id]}:`, {
            types: resultType
        });

        return resultType;
    }

    /**
     * Проверяет наличие URL в тексте
     */
    containsUrl(text) {
        if (!text) return false;
        const urlPattern = /(https?:\/\/[^\s]+)/g;
        return urlPattern.test(text);
    }

    /**
     * Обрабатывает все сообщения
     */
    async processAllMessages(messages) {
        this.logger.info(`Начало обработки ${messages.length} сообщений`);
        this.logger.info('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

        const fields = this.config.supabase.fields;
        const updates = [];

        // ============================================================
        // ЭТАП 1: Определение ролей
        // ============================================================
        this.logger.info('📝 ЭТАП 1/3: Определение ролей...');
        const BATCH_SIZE = 100;

        for (let batch = 0; batch < messages.length; batch += BATCH_SIZE) {
            const batchEnd = Math.min(batch + BATCH_SIZE, messages.length);

            for (let i = batch; i < batchEnd; i++) {
                const message = messages[i];
                const role = this.determineRole(message);
                const contentTypes = this.determineContentTypes(message);

                if (!updates[i]) {
                    updates[i] = {
                        id: message[fields.id],
                        data: {}
                    };
                }

                updates[i].data[fields.role] = role;
                updates[i].data[fields.contentTypes] = contentTypes;
            }

            this.logger.info(`Роли определены: ${batchEnd}/${messages.length}`);

            // Даем UI время на обновление
            await new Promise(resolve => setTimeout(resolve, 0));
        }

        this.logger.success(`✅ Роли определены для ${messages.length} сообщений`);
        this.logger.info('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

        // ============================================================
        // ЭТАП 2: Формирование недельных кластеров
        // ============================================================
        this.logger.info('📅 ЭТАП 2/3: Формирование недельных кластеров...');

        for (let batch = 0; batch < messages.length; batch += BATCH_SIZE) {
            const batchEnd = Math.min(batch + BATCH_SIZE, messages.length);

            for (let i = batch; i < batchEnd; i++) {
                // ВАЖНО: используем полный массив messages для корректного построения кластера
                const weeklyCluster = this.buildWeeklyCluster(messages, i);
                updates[i].data[fields.weeklyCluster] = JSON.stringify(weeklyCluster);
            }

            this.logger.info(`Недельные кластеры: ${batchEnd}/${messages.length}`);

            // Даем UI время на обновление
            await new Promise(resolve => setTimeout(resolve, 0));
        }

        this.logger.success(`✅ Недельные кластеры сформированы для ${messages.length} сообщений`);
        this.logger.info('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

        // ============================================================
        // ЭТАП 3: Формирование дневных кластеров
        // ============================================================
        this.logger.info('🌅 ЭТАП 3/3: Формирование дневных кластеров...');

        for (let batch = 0; batch < messages.length; batch += BATCH_SIZE) {
            const batchEnd = Math.min(batch + BATCH_SIZE, messages.length);

            for (let i = batch; i < batchEnd; i++) {
                // ВАЖНО: используем полный массив messages для корректного построения кластера
                const dailyCluster = this.buildDailyCluster(messages, i);
                updates[i].data[fields.dailyCluster] = JSON.stringify(dailyCluster);
            }

            this.logger.info(`Дневные кластеры: ${batchEnd}/${messages.length}`);

            // Даем UI время на обновление
            await new Promise(resolve => setTimeout(resolve, 0));
        }

        this.logger.success(`✅ Дневные кластеры сформированы для ${messages.length} сообщений`);
        this.logger.info('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        this.logger.success(`🎉 Обработка завершена! Подготовлено ${updates.length} обновлений`);

        return updates;
    }
}

module.exports = DataProcessor;
