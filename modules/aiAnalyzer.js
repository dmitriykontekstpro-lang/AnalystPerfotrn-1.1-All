const classifyPrompt = require('./prompts/classify');
const extractTaskPrompt = require('./prompts/extractTask');
const identifyTaskPrompt = require('./prompts/identifyTask');
const aggregateTaskPrompt = require('./prompts/aggregateTask');

/**
 * AI Analyzer для классификации сообщений и извлечения задач
 * Использует OpenAI API с двухпроходной обработкой задач
 */
class AIAnalyzer {
    constructor(config, logger) {
        this.config = config;
        this.logger = logger;
        this.openaiKey = config.openai?.apiKey || null;
        this.delay = 100; // ms between requests (10 req/sec)
        this.taskIdCounter = {}; // Счетчик для генерации уникальных task_id
    }

    /**
     * Генерация уникального task_id
     */
    generateTaskId(date) {
        const dateStr = date.toISOString().slice(0, 10).replace(/-/g, ''); // YYYYMMDD

        if (!this.taskIdCounter[dateStr]) {
            this.taskIdCounter[dateStr] = 1;
        }

        const counter = this.taskIdCounter[dateStr].toString().padStart(4, '0');
        this.taskIdCounter[dateStr]++;

        return `TASK-${dateStr}-${counter}`;
    }

    /**
     * Проверка наличия API ключа
     */
    checkApiKey() {
        if (!this.openaiKey) {
            throw new Error('OpenAI API ключ не настроен. Добавьте ключ в настройках.');
        }
    }

    /**
     * Задержка между запросами
     */
    async sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /**
     * Retry логика для запросов к OpenAI
     */
    async withRetry(fn, maxRetries = 3) {
        for (let i = 0; i < maxRetries; i++) {
            try {
                return await fn();
            } catch (error) {
                this.logger.debug(`Попытка ${i + 1}/${maxRetries} failed:`, error.message);

                // Rate limit - ждем дольше
                if (error.status === 429 || error.message?.includes('rate limit')) {
                    const waitTime = 5000 * (i + 1); // Exponential backoff
                    this.logger.warning(`Rate limit. Ожидание ${waitTime / 1000}с...`);
                    await this.sleep(waitTime);
                    continue;
                }

                // Последняя попытка - пробрасываем ошибку
                if (i === maxRetries - 1) {
                    throw error;
                }

                // Общая ошибка - короткая пауза
                await this.sleep(1000 * (i + 1));
            }
        }
    }

    /**
     * Запрос к OpenAI API
     */
    async callOpenAI(messages, model = 'gpt-4o-mini', temperature = 0.3, maxTokens = 150) {
        this.checkApiKey();

        const response = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${this.openaiKey}`
            },
            body: JSON.stringify({
                model,
                messages,
                temperature,
                max_tokens: maxTokens
            })
        });

        if (!response.ok) {
            const error = await response.json();
            throw new Error(`OpenAI API error: ${error.error?.message || response.statusText}`);
        }

        const data = await response.json();
        return data.choices[0].message.content.trim();
    }

    /**
     * Этап 1: Классификация типа сообщения
     */
    async classifyMessage(message) {
        const senderName = [
            message.sender_first_name,
            message.sender_last_name
        ].filter(Boolean).join(' ') || message.sender_username || 'Unknown';

        const role = message.role || 'unknown';

        const messages = [
            { role: 'system', content: classifyPrompt.SYSTEM_PROMPT },
            { role: 'user', content: classifyPrompt.createUserPrompt(message, senderName, role) }
        ];

        const result = await this.withRetry(async () => {
            const response = await this.callOpenAI(messages, 'gpt-4o-mini', 0.3, 50);

            // Валидация ответа
            if (!classifyPrompt.validateMessageType(response)) {
                this.logger.warning(`Неверный тип сообщения от AI: "${response}". Используем "Реплика"`);
                return 'Реплика';
            }

            return response;
        });

        this.logger.debug(`Классификация: "${message.content?.substring(0, 30)}..." → ${result}`);

        return result;
    }

    /**
     * ПРОХОД А: Идентификация и группировка задач (присвоение task_id)
     */
    async identifyAndGroupTask(message, dailyCluster, existingTaskIds) {
        const messages = [
            { role: 'system', content: identifyTaskPrompt.SYSTEM_PROMPT },
            { role: 'user', content: identifyTaskPrompt.createUserPrompt(message, dailyCluster, existingTaskIds) }
        ];

        const result = await this.withRetry(async () => {
            const response = await this.callOpenAI(messages, 'gpt-4o', 0.2, 300);

            // Очищаем от markdown
            let cleanResponse = response.trim();
            if (cleanResponse.startsWith('```json')) {
                cleanResponse = cleanResponse.replace(/^```json\s*/, '').replace(/\s*```$/, '');
            } else if (cleanResponse.startsWith('```')) {
                cleanResponse = cleanResponse.replace(/^```\s*/, '').replace(/\s*```$/, '');
            }
            cleanResponse = cleanResponse.trim();

            try {
                const identification = JSON.parse(cleanResponse);

                // Валидация
                const validation = identifyTaskPrompt.validateIdentification(identification);
                if (!validation.valid) {
                    throw new Error(`Validation failed: ${validation.error}`);
                }

                // Если AI не дал task_id, но сказал что это задача - генерируем
                if (identification.is_task_related && !identification.task_id) {
                    identification.task_id = this.generateTaskId(new Date(message.sent_at));
                }

                return identification;
            } catch (parseError) {
                this.logger.error(`Failed to parse identification:`, response);
                throw new Error(`Invalid JSON from OpenAI: ${parseError.message}`);
            }
        });

        this.logger.debug(`Идентификация: ID=${message.id} → task_id=${result.task_id}, type=${result.relationship_type}`);

        return result;
    }

    /**
     * ПРОХОД Б: Агрегация полного JSON задачи по task_id
     */
    async aggregateTaskData(taskMessages, taskId) {
        const currentDate = new Date().toLocaleString('ru-RU', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
        });

        const messages = [
            { role: 'system', content: aggregateTaskPrompt.SYSTEM_PROMPT },
            { role: 'user', content: aggregateTaskPrompt.createUserPrompt(taskMessages, taskId, currentDate) }
        ];

        const result = await this.withRetry(async () => {
            const response = await this.callOpenAI(messages, 'gpt-4o-mini', 0.4, 3000);

            // Очищаем от markdown
            let cleanResponse = response.trim();
            if (cleanResponse.startsWith('```json')) {
                cleanResponse = cleanResponse.replace(/^```json\s*/, '').replace(/\s*```$/, '');
            } else if (cleanResponse.startsWith('```')) {
                cleanResponse = cleanResponse.replace(/^```\s*/, '').replace(/\s*```$/, '');
            }
            cleanResponse = cleanResponse.trim();

            try {
                const taskData = JSON.parse(cleanResponse);

                // Валидация
                const validation = aggregateTaskPrompt.validateAggregatedTask(taskData);
                if (!validation.valid) {
                    throw new Error(`Validation failed: ${validation.error}`);
                }

                return taskData;
            } catch (parseError) {
                this.logger.error(`Failed to parse aggregated task:`, response);
                throw new Error(`Invalid JSON from OpenAI: ${parseError.message}`);
            }
        });

        this.logger.debug(`Агрегация: task_id=${taskId} → "${result.task_title}" (${result.related_messages_count} msgs)`);

        return result;
    }

    /**
     * ДВУХПРОХОДНАЯ обработка: Классификация + Группировка + Агрегация задач
     * @param {Boolean} forceReprocess - Принудительная переобработка (по умолчанию false)
     * @param {Function} fetchTaskHistory - Функция для получения истории (taskId) => Promise<Array>
     */
    async analyzeAllMessages(messages, onSave, forceReprocess = false, fetchTaskHistory = null) {
        this.checkApiKey();
        this.logger.info(`Начало AI анализа ${messages.length} сообщений (BATCH MODE)`);

        // 1. Группируем сообщения по ДНЯМ
        const messagesByDay = {};
        const todayStr = new Date().toISOString().split('T')[0];

        messages.forEach(msg => {
            if (!msg.sent_at) return;
            const dateStr = new Date(msg.sent_at).toISOString().split('T')[0];

            // ПРОПУСКАЕМ ТЕКУЩИЙ ДЕНЬ (согласно требованию)
            if (dateStr === todayStr) return;

            if (!messagesByDay[dateStr]) messagesByDay[dateStr] = [];
            messagesByDay[dateStr].push(msg);
        });

        const daysToProcess = Object.keys(messagesByDay).sort();
        this.logger.info(`📅 Найдено прошлых дней для анализа: ${daysToProcess.length}`);

        if (daysToProcess.length === 0) {
            this.logger.warning('Нет завершенных дней для анализа.');
            return { tasksIdentified: 0 };
        }

        let identifiedCount = 0;

        // ============================================================
        // ПРОХОД А: Пакетный анализ по дням
        // ============================================================
        for (const dateStr of daysToProcess) {
            const dayMessages = messagesByDay[dateStr];

            // Берем ПОСЛЕДНЕЕ сообщение дня (оно содержит самый полный daily_cluster)
            // Сортируем чтобы найти последнее
            dayMessages.sort((a, b) => new Date(a.sent_at) - new Date(b.sent_at));
            const lastMsg = dayMessages[dayMessages.length - 1];

            this.logger.info(`🔍 Анализ дня: ${dateStr}`);

            // ЗАЩИТА ОТ ПОВТОРНОГО АНАЛИЗА ДНЯ
            // Если в этом дне уже есть распознанные задачи (task_id существует), 
            // и мы не просим принудительно (forceReprocess), то пропускаем.
            if (!forceReprocess) {
                const alreadyProcessed = dayMessages.some(m => m.task_id || m.taskId);
                if (alreadyProcessed) {
                    this.logger.info(`   ⏩ День ${dateStr} уже обработан (найдены задачи). Пропуск.`);
                    continue;
                }
            }

            // ФОРМИРУЕМ КЛАСТЕР ИЗ ПАМЯТИ (Гарантируем полноту картины дня)
            // Вместо чтения из БД, собираем из messagesByDay[dateStr]
            const dayMessagesRaw = messagesByDay[dateStr];

            // Сортировка по времени
            dayMessagesRaw.sort((a, b) => new Date(a.sent_at) - new Date(b.sent_at));

            const dailyCluster = {
                date: dateStr,
                messages: dayMessagesRaw.map(msg => {
                    // Форматируем данные для AI (аналог логики DataProcessor)
                    const fields = this.config.supabase.fields;

                    // Имя
                    const firstName = msg[fields.senderFirstName] || '';
                    const lastName = msg[fields.senderLastName] || '';
                    const username = msg[fields.senderUsername] || '';
                    const fullName = `${firstName} ${lastName}`.trim() || username || 'Unknown';

                    // Роль (берем из БД если есть, или считаем если надо. Но обычно role определяется ранее)
                    // Для AI анализатора нам важно просто различать участников.
                    // Если role записано в БД - берем его.
                    const role = msg.role || 'unknown';

                    // Файлы
                    let attachedFiles = [];
                    try {
                        const rawMedia = msg[fields.mediaSource];
                        const mediaData = typeof rawMedia === 'string' ? JSON.parse(rawMedia) : rawMedia;
                        if (mediaData) {
                            if (Array.isArray(mediaData)) attachedFiles = mediaData.map(m => m.file_path || m.url).filter(Boolean);
                            else if (mediaData.file_path || mediaData.url) attachedFiles.push(mediaData.file_path || mediaData.url);
                        }
                    } catch (e) { }

                    // Текст
                    const text = msg.content || msg.message_text || '';

                    return {
                        id: msg.id,
                        text: text,
                        timestamp: msg.sent_at,
                        sender: fullName,
                        role: role,
                        attached_files: attachedFiles
                    };
                })
            };

            if (dailyCluster.messages.length === 0) continue;

            // ОТПРАВЛЯЕМ ВЕСЬ КЛАСТЕР НА AI
            try {
                const promptMessages = [
                    { role: 'system', content: identifyTaskPrompt.SYSTEM_PROMPT },
                    { role: 'user', content: identifyTaskPrompt.createUserPrompt(dailyCluster) }
                ];

                const response = await this.withRetry(async () => {
                    return await this.callOpenAI(promptMessages, 'gpt-4o-mini', 0.2, 2000);
                });

                // Парсим ответ (Map: ID -> TaskData)
                let cleanResponse = response.replace(/```json/g, '').replace(/```/g, '').trim();
                const tasksMap = JSON.parse(cleanResponse);

                // Применяем результаты ко всем сообщениям этого дня
                let taskGroups = {}; // task_id -> Array of messages with text/sender

                for (const [msgId, taskInfo] of Object.entries(tasksMap)) {
                    if (taskInfo.task_id) {
                        identifiedCount++;

                        // Сохраняем результат идентификации (Pass A)
                        await onSave({ id: msgId }, {
                            taskId: taskInfo.task_id,
                            relationshipType: taskInfo.type || 'primary',
                            taskData: null
                        });

                        // Собираем данные для Агрегации (Pass B)
                        if (!taskGroups[taskInfo.task_id]) taskGroups[taskInfo.task_id] = [];

                        // Нам нужно найти само сообщение из dailyCluster чтобы взять текст
                        const originalMsg = dailyCluster.messages.find(m => m.id == msgId);
                        if (originalMsg) {
                            taskGroups[taskInfo.task_id].push({
                                ...originalMsg,
                                relationshipType: taskInfo.type // Добавляем тип, который определил AI
                            });
                        }
                    }
                }

                this.logger.success(`   ✅ День ${dateStr}: выявлено ${Object.keys(tasksMap).length} элементов задач.`);

                // ============================================================
                // ПРОХОД Б: Агрегация (сразу же, пока в контексте дня)
                // ============================================================
                const taskIds = Object.keys(taskGroups);
                if (taskIds.length > 0) {
                    this.logger.info(`   📋 Агрегация задач для дня ${dateStr} (Всего: ${taskIds.length})...`);

                    for (const taskId of taskIds) {
                        let groupMessages = taskGroups[taskId];

                        // !!! ПОДГРУЗКА ИСТОРИИ !!!
                        if (fetchTaskHistory) {
                            try {
                                this.logger.debug(`      📥 Загрузка истории для ${taskId}...`);
                                const historyMessages = await fetchTaskHistory(taskId);
                                if (historyMessages && historyMessages.length > 0) {
                                    // Объединяем текущие сообщения с историческими
                                    // Используем Map для дедупликации по ID
                                    const combinedMap = new Map();

                                    // Сначала старые (история)
                                    historyMessages.forEach(m => {
                                        // Нормализуем поля если они отличаются в БД
                                        combinedMap.set(m.id, {
                                            ...m,
                                            // В истории уже должны быть типы, если нет - ставим unknown
                                            relationshipType: m.relationship_type || m.relationshipType || 'unknown',
                                            text: m.content || m.message_text || m.text // Ensure text field
                                        });
                                    });

                                    // Потом новые (текущая группа, более приоритетные/свежие в плане полей из кластера)
                                    groupMessages.forEach(m => {
                                        combinedMap.set(m.id, m);
                                    });

                                    groupMessages = Array.from(combinedMap.values());
                                    // Сортируем по времени
                                    groupMessages.sort((a, b) => new Date(a.timestamp || a.sent_at) - new Date(b.timestamp || b.sent_at));

                                    this.logger.debug(`      ➕ История добавлена. Всего сообщений в контексте: ${groupMessages.length}`);
                                }
                            } catch (histErr) {
                                this.logger.error(`      ⚠️ Не удалось загрузить историю задачи: ${histErr.message}`);
                            }
                        }

                        try {
                            // 1. Ищем PRIMARY сообщение (Саму задачу)
                            // Мы сохраняем карточку задачи ТОЛЬКО в сообщение-постановщик.
                            const primaryMsg = groupMessages.find(m => m.relationshipType === 'primary');

                            if (primaryMsg) {
                                // Генерируем карточку задачи только если есть куда её положить (в начало)
                                const taskData = await this.aggregateTaskData(groupMessages, taskId);

                                // Сохраняем JSON карточки в БД
                                await onSave({ id: primaryMsg.id }, {
                                    taskId: taskId,
                                    relationshipType: 'primary',
                                    taskData: taskData
                                });
                                this.logger.debug(`      💾 Задача ${taskId} сохранена/обновлена в MSG ${primaryMsg.id}`);
                            } else {
                                this.logger.debug(`      ⚠️ Пропуск агрегации ${taskId}: в этом дне нет START сообщения (только обсуждение).`);
                            }

                        } catch (aggErr) {
                            this.logger.error(`      ❌ Ошибка агрегации ${taskId}: ${aggErr.message}`);
                        }

                        // Пауза между задачами
                        await this.sleep(1000);
                    }
                }

                // Пауза между днями
                await this.sleep(2000);

            } catch (err) {
                this.logger.error(`   ❌ Ошибка анализа дня ${dateStr}: ${err.message}`);
            }
        }

        return { tasksIdentified: identifiedCount };
    }
}

module.exports = AIAnalyzer;
