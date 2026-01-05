const { ipcRenderer } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const Logger = require('./modules/logger.js');
const SupabaseClient = require('./modules/supabaseClient.js');
const DataProcessor = require('./modules/dataProcessor.js');
const AIAnalyzer = require('./modules/aiAnalyzer.js');
const MediaAnalyzer = require('./modules/mediaAnalyzer.js');
const ContextGenerator = require('./modules/contextGenerator.js');

// Глобальные переменные
let config = null;
let logger = null;
let supabaseClient = null;
let dataProcessor = null;
let aiAnalyzer = null;
let mediaAnalyzer = null;
let contextGenerator = null;

// Инициализация при загрузке
document.addEventListener('DOMContentLoaded', async () => {
    // Инициализация логгера
    logger = new Logger();
    logger.init(
        document.getElementById('logContent'),
        document.getElementById('autoScrollLog')
    );

    logger.info('🚀 Инициализация приложения...');

    // Загрузка конфигурации
    await loadConfiguration();

    // Настройка обработчиков событий
    setupEventHandlers();

    logger.success('✅ Приложение готово к работе');
});

// Загрузка конфигурации
async function loadConfiguration() {
    try {
        config = await ipcRenderer.invoke('get-config');
        logger.debug('Конфигурация загружена', config);

        // Заполнение полей формы
        document.getElementById('supabaseUrl').value = config.supabase.url || '';
        document.getElementById('supabaseKey').value = config.supabase.anonKey || '';
        document.getElementById('tableName').value = config.supabase.tableName || '';
        document.getElementById('openaiKey').value = config.openai?.apiKey || '';
        // Дефолт изменен на document_metadata
        document.getElementById('mediaSourceField').value = config.supabase.fields?.mediaSource || 'document_metadata';

        // Инициализация клиентов
        supabaseClient = new SupabaseClient(config, logger);
        dataProcessor = new DataProcessor(config, logger);
        aiAnalyzer = new AIAnalyzer(config, logger);
        mediaAnalyzer = new MediaAnalyzer(config, logger);
        contextGenerator = new ContextGenerator(supabaseClient, config.openai, logger);

        // Автоподключение если есть данные
        if (config.supabase.url && config.supabase.anonKey) {
            logger.info('Найдены сохраненные настройки, пытаюсь подключиться...');
            await testConnection();
        }
    } catch (error) {
        logger.error(`Ошибка загрузки конфигурации: ${error.message}`);
    }
}

// Настройка обработчиков событий
function setupEventHandlers() {
    // Открытие модального окна настроек
    document.getElementById('settingsBtn').addEventListener('click', () => {
        document.getElementById('settingsModal').classList.add('active');
    });

    // Закрытие модального окна
    document.getElementById('closeModal').addEventListener('click', () => {
        document.getElementById('settingsModal').classList.remove('active');
    });

    // Закрытие по клику вне окна
    document.getElementById('settingsModal').addEventListener('click', (e) => {
        if (e.target.id === 'settingsModal') {
            document.getElementById('settingsModal').classList.remove('active');
        }
    });

    // Закрытие по Escape
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            document.getElementById('settingsModal').classList.remove('active');
        }
    });

    // Сохранение конфигурации
    document.getElementById('saveConfigBtn').addEventListener('click', async () => {
        await saveConfiguration();
    });

    // Проверка подключения
    document.getElementById('testConnectionBtn').addEventListener('click', async () => {
        await testConnection();
    });

    // Обработка данных
    document.getElementById('processDataBtn').addEventListener('click', async () => {
        await processData();
    });

    // --- NEW: ПОЛНЫЙ ЦИКЛ ---
    const runAllBtn = document.getElementById('runPipelineBtn');
    if (runAllBtn) {
        runAllBtn.addEventListener('click', async () => {
            await runFullPipeline();
        });
    }

    // AI Анализатор
    document.getElementById('aiAnalyzerBtn').addEventListener('click', async () => {
        await processAIAnalysis();
    });

    // OCR Анализ
    document.getElementById('ocrBtn').addEventListener('click', async () => {
        await processOCR();
    });

    // Контекст (Неделя)
    document.getElementById('contextBtn').addEventListener('click', async () => {
        await processContextGeneration();
    });

    // Очистка лога
    document.getElementById('clearLogBtn').addEventListener('click', () => {
        logger.clear();
    });
}

// Сохранение конфигурации
async function saveConfiguration() {
    try {
        logger.info('💾 Сохранение конфигурации...');

        const url = document.getElementById('supabaseUrl').value.trim();
        const key = document.getElementById('supabaseKey').value.trim();
        const table = document.getElementById('tableName').value.trim();
        const openaiKey = document.getElementById('openaiKey').value.trim();
        const mediaSource = document.getElementById('mediaSourceField').value.trim() || 'document_metadata';

        if (!url || !key || !table) {
            logger.warning('Все поля Supabase должны быть заполнены');
            return;
        }

        config.supabase.url = url;
        config.supabase.anonKey = key;
        config.supabase.tableName = table;

        // Специфичное поле для медиа
        config.supabase.fields.mediaSource = mediaSource;

        if (!config.openai) {
            config.openai = {};
        }
        config.openai.apiKey = openaiKey;

        await ipcRenderer.invoke('save-config', config);

        // Переинициализация клиентов
        supabaseClient = new SupabaseClient(config, logger);
        dataProcessor = new DataProcessor(config, logger);
        aiAnalyzer = new AIAnalyzer(config, logger);
        mediaAnalyzer = new MediaAnalyzer(config, logger);
        contextGenerator = new ContextGenerator(supabaseClient, config.openai, logger);

        logger.success('✅ Конфигурация сохранена');

        // Автоматическая проверка подключения
        await testConnection();
    } catch (error) {
        logger.error(`Ошибка сохранения: ${error.message}`);
    }
}

// Проверка подключения
async function testConnection() {
    try {
        logger.info('🔌 Проверка подключения к Supabase...');

        const statusIndicator = document.getElementById('statusIndicator');
        const statusText = document.getElementById('statusText');

        const result = await supabaseClient.connect();

        if (result.success) {
            statusIndicator.classList.add('connected');
            statusText.textContent = 'Подключено';
            logger.success('✅ Подключение установлено');
            checkMondaySchedule();
            return true;
        } else {
            statusIndicator.classList.remove('connected');
            statusText.textContent = 'Ошибка подключения';
            logger.error(`❌ ${result.error}`);
            return false;
        }
    } catch (error) {
        logger.error(`Ошибка: ${error.message}`);
        return false;
    }
}

// Обработка данных
async function processData() {
    try {
        logger.info('🔄 Запуск обработки данных...');
        logger.info('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

        // Проверка подключения
        if (!supabaseClient.isConnected) {
            logger.warning('Нет подключения к Supabase');
            const connected = await testConnection();
            if (!connected) {
                logger.error('Не удалось подключиться. Обработка отменена.');
                return;
            }
        }

        // Блокируем кнопку
        const processBtn = document.getElementById('processDataBtn');
        processBtn.disabled = true;
        processBtn.querySelector('.btn-text').textContent = 'Обрабатываю...';

        // Получаем общее количество сообщений
        logger.info('📊 Подсчет сообщений...');

        // Сначала общее количество
        const totalResult = await supabaseClient.getTotalCount(false);
        if (!totalResult.success) {
            throw new Error('Не удалось получить общее количество сообщений');
        }
        const totalMessages = totalResult.count;

        // Затем количество необработанных
        const unprocessedResult = await supabaseClient.getTotalCount(true);
        if (!unprocessedResult.success) {
            throw new Error('Не удалось получить количество необработанных сообщений');
        }
        const unprocessedMessages = unprocessedResult.count;

        const alreadyProcessed = totalMessages - unprocessedMessages;

        logger.info(`Всего сообщений в БД: ${totalMessages}`);
        logger.success(`✅ Уже обработано: ${alreadyProcessed}`);
        logger.info(`🔄 Осталось обработать: ${unprocessedMessages}`);

        if (unprocessedMessages === 0) {
            logger.success('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
            logger.success('🎉 Все сообщения уже обработаны!');
            logger.info('Нет новых данных для обработки');
            logger.success('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
            return;
        }

        // Обработка по батчам
        const BATCH_SIZE = 100;
        let offset = 0;
        let allMessages = [];

        logger.info('📥 ЗАГРУЗКА: Чтение необработанных сообщений батчами по 100...');

        // Загружаем все необработанные сообщения батчами
        while (offset < unprocessedMessages) {
            const batchResult = await supabaseClient.getMessagesBatch(offset, BATCH_SIZE, true);

            if (!batchResult.success) {
                throw new Error('Ошибка загрузки батча');
            }

            allMessages = allMessages.concat(batchResult.data);
            offset += BATCH_SIZE;

            logger.info(`Загружено ${allMessages.length}/${unprocessedMessages} необработанных сообщений`);
        }

        logger.success(`✅ Загружено ${allMessages.length} необработанных сообщений`);

        // Шаг 2: Обработка сообщений (три этапа внутри)
        const updates = await dataProcessor.processAllMessages(allMessages);

        // Шаг 3: Сохранение в БД
        logger.info('💾 СОХРАНЕНИЕ: Запись обновлений в Supabase...');
        logger.debug('Начало пакетного обновления...');

        const updateResult = await supabaseClient.batchUpdate(updates);

        if (updateResult.success) {
            logger.success('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
            logger.success('🎉 ОБРАБОТКА ЗАВЕРШЕНА УСПЕШНО!');
            logger.success(`   Успешно: ${updateResult.successCount}`);
            if (updateResult.errorCount > 0) {
                logger.warning(`   Ошибок: ${updateResult.errorCount}`);
            }
            logger.success('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        }

    } catch (error) {
        logger.error('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        logger.error(`❌ ОШИБКА ОБРАБОТКИ: ${error.message}`);
        logger.debug('Детали ошибки:', error);
        logger.error('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    } finally {
        // Разблокируем кнопку
        const processBtn = document.getElementById('processDataBtn');
        processBtn.disabled = false;
        processBtn.querySelector('.btn-text').textContent = 'Дополнить данные';
    }
}

// AI Анализ сообщений (построчная обработка с немедленным сохранением)
async function processAIAnalysis() {
    try {
        logger.info('🤖 Запуск AI анализа...');
        logger.info('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

        // Проверка подключения
        if (!supabaseClient.isConnected) {
            logger.warning('Нет подключения к Supabase');
            const connected = await testConnection();
            if (!connected) {
                logger.error('Не удалось подключиться. AI анализ отменен.');
                return;
            }
        }

        // Проверка OpenAI ключа
        if (!config.openai?.apiKey) {
            logger.error('OpenAI API ключ не настроен!');
            logger.info('Откройте настройки (шестеренка) и добавьте OpenAI API key');
            return;
        }

        // Блокируем кнопку
        const aiBtn = document.getElementById('aiAnalyzerBtn');
        aiBtn.disabled = true;
        aiBtn.querySelector('.btn-text').textContent = 'Анализирую...';

        // Подсчет сообщений
        logger.info('📊 Подсчет сообщений...');

        const totalResult = await supabaseClient.getTotalCount(false);
        if (!totalResult.success) {
            throw new Error('Не удалось получить количество сообщений');
        }
        const totalMessages = totalResult.count;

        logger.info(`Всего сообщений в БД: ${totalMessages}`);

        // Загрузка всех сообщений (нужны все для контекста дневных кластеров)
        const BATCH_SIZE = 50; // Уменьшен для стабильности
        let offset = 0;
        let allMessages = [];

        logger.info('📥 Загрузка сообщений...');

        while (offset < totalMessages) {
            try {
                const batchResult = await supabaseClient.getMessagesBatch(offset, BATCH_SIZE, false);

                if (!batchResult.success) {
                    throw new Error(`Ошибка: ${batchResult.error || 'Unknown'}`);
                }

                if (!batchResult.data || batchResult.data.length === 0) {
                    logger.warning(`Пустой батч на offset ${offset}, останавливаем`);
                    break;
                }

                allMessages = allMessages.concat(batchResult.data);
                offset += BATCH_SIZE;

                logger.info(`Загружено ${allMessages.length}/${totalMessages} сообщений`);

                // Задержка между батчами
                await new Promise(resolve => setTimeout(resolve, 100));

            } catch (batchError) {
                logger.error(`❌ Ошибка батча offset ${offset}: ${batchError.message}`);
                logger.warning(`Повтор через 2 сек...`);

                await new Promise(resolve => setTimeout(resolve, 2000));

                // Повторная попытка
                try {
                    const retryResult = await supabaseClient.getMessagesBatch(offset, BATCH_SIZE, false);
                    if (retryResult.success && retryResult.data) {
                        allMessages = allMessages.concat(retryResult.data);
                        offset += BATCH_SIZE;
                        logger.success(`✅ Повтор успешен`);
                    } else {
                        throw new Error('Повтор неудачен');
                    }
                } catch (retryError) {
                    logger.error(`Критическая ошибка загрузки. Используем ${allMessages.length} сообщений.`);
                    break; // Используем то что есть
                }
            }
        }

        if (allMessages.length === 0) {
            throw new Error('Не удалось загрузить ни одного сообщения!');
        }

        logger.success(`✅ Загружено ${allMessages.length} сообщений`);
        logger.info('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

        // Счетчики для статистики
        let savedCount = 0;
        let errorCount = 0;

        // Callback для немедленного сохранения каждого сообщения
        const onSave = async (message, analysisResult) => {
            try {
                const fields = config.supabase.fields;
                const updateData = {
                    [fields.messageType]: analysisResult.messageType
                };

                if (analysisResult.taskId) {
                    updateData[fields.taskId] = analysisResult.taskId;
                }

                if (analysisResult.relationshipType) {
                    updateData[fields.relationshipType] = analysisResult.relationshipType;
                }

                if (analysisResult.taskData) {
                    // Для JSONB колонки отправляем объект, Supabase сам его обработает
                    // НЕ используем JSON.stringify, иначе это будет строка внутри JSON
                    updateData[fields.taskData] = analysisResult.taskData;
                    logger.debug(`💾 Сохранение данных задачи для ID ${message[fields.id]}...`);
                }

                const result = await supabaseClient.updateMessage(message[fields.id], updateData);

                if (result.success) {
                    savedCount++;
                } else {
                    errorCount++;
                    logger.error(`❌ Ошибка сохранения ID ${message[fields.id]}: ${result.error}`);
                }
            } catch (error) {
                errorCount++;
                logger.error(`Ошибка сохранения: ${error.message}`);
            }
        };

        // Helper для получения полной истории задачи
        const fetchTaskHistory = async (taskId) => {
            try {
                // Используем прямой запрос к клиенту Supabase
                const { data, error } = await supabaseClient.client
                    .from(config.supabase.tableName)
                    .select('*')
                    .eq(config.supabase.fields.taskId, taskId);

                if (error) throw error;
                return data || [];
            } catch (e) {
                logger.error(`Ошибка получения истории для ${taskId}: ${e.message}`);
                return [];
            }
        };

        // AI Анализ с построчным сохранением (ДВУХПРОХОДНЫЙ)
        // Передаем fetchTaskHistory четвертым аргументом
        const results = await aiAnalyzer.analyzeAllMessages(allMessages, onSave, false, fetchTaskHistory);

        // Финальная статистика
        logger.success('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        logger.success('🎉 ДВУХПРОХОДНЫЙ AI АНАЛИЗ ЗАВЕРШЕН!');
        logger.success(`   Сообщений классифицировано: ${results.classified || allMessages.length}`);
        logger.success(`   Задач идентифицировано: ${results.tasksIdentified || 0}`);
        logger.success(`   Задач агрегировано: ${results.tasksAggregated || 0}`);
        logger.success(`   Успешно сохранено записей: ${savedCount}`);
        if (errorCount > 0) {
            logger.warning(`   ⚠️ Ошибок сохранения: ${errorCount}`);
        }
        logger.success('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

    } catch (error) {
        logger.error('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        logger.error(`❌ ОШИБКА AI АНАЛИЗА: ${error.message}`);
        logger.debug('Детали ошибки:', error);
        logger.error('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    } finally {
        // Разблокируем кнопку
        const aiBtn = document.getElementById('aiAnalyzerBtn');
        aiBtn.disabled = false;
        aiBtn.querySelector('.btn-text').textContent = 'AI Анализатор';
    }
}


// Вспомогательная функция для скачивания файла
function downloadFile(url, dest) {
    return new Promise((resolve, reject) => {
        const file = fs.createWriteStream(dest);
        https.get(url, (response) => {
            if (response.statusCode !== 200) {
                reject(new Error(`Failed to download: ${response.statusCode}`));
                return;
            }
            response.pipe(file);
            file.on('finish', () => {
                file.close(() => resolve(dest));
            });
        }).on('error', (err) => {
            fs.unlink(dest, () => { });
            reject(err);
        });
    });
}

// OCR Анализ медиа
async function processOCR() {
    try {
        logger.info('👁️ Запуск OCR анализа...');
        logger.info('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

        // Проверка подключения
        if (!supabaseClient.isConnected) {
            logger.warning('Нет подключения к Supabase');
            const connected = await testConnection();
            if (!connected) {
                logger.error('Не удалось подключиться. Обработка отменена.');
                return;
            }
        }

        // Блокируем кнопку
        const processBtn = document.getElementById('ocrBtn');
        processBtn.disabled = true;
        processBtn.querySelector('.btn-text').textContent = 'Анализирую...';

        // Получаем поля из конфига (по умолчанию document_metadata)
        const mediaFieldsRaw = config.supabase.fields.mediaSource || 'document_metadata';
        const mediaFields = mediaFieldsRaw.split(',').map(f => f.trim());

        // Загрузка сообщений
        logger.info(`🔍 Поиск по столбцам: ${mediaFields.join(', ')}...`);
        const totalResult = await supabaseClient.getTotalCount(false);
        const totalMessages = totalResult.count;

        let processedCount = 0;
        let skippedCount = 0;
        let errorCount = 0;

        const BATCH_SIZE = 50;
        let offset = 0;

        // Создаем временную директорию
        const tempDir = path.join(os.tmpdir(), 'ocr_analysis');
        if (!fs.existsSync(tempDir)) {
            fs.mkdirSync(tempDir);
        }

        while (offset < totalMessages) {
            const batchResult = await supabaseClient.getMessagesBatch(offset, BATCH_SIZE, false);

            if (!batchResult.success || !batchResult.data) {
                logger.error('Ошибка загрузки батча');
                break;
            }

            for (const message of batchResult.data) {
                // Если уже есть OCR - пропускаем
                if (message.ocr_data) {
                    skippedCount++;
                    continue;
                }

                // Собираем уникальные ссылки из ВСЕХ указанных полей
                let distinctUrls = new Set();

                for (const field of mediaFields) {
                    const rawData = message[field];
                    if (!rawData) continue;

                    let foundUrls = [];

                    // 1. Array (Postgres text[] или JSON array)
                    if (Array.isArray(rawData)) {
                        foundUrls = rawData;
                    }
                    // 2. Object (JSONB) - ищем поля media_url, media_urls
                    else if (typeof rawData === 'object' && rawData !== null) {
                        // Основные поля для document_metadata
                        if (rawData.media_url) foundUrls.push(rawData.media_url);
                        if (rawData.media_urls && Array.isArray(rawData.media_urls)) {
                            foundUrls = foundUrls.concat(rawData.media_urls);
                        }

                        // Фолбэк на старые имена полей
                        if (rawData.url) foundUrls.push(rawData.url);
                        if (rawData.file_url) foundUrls.push(rawData.file_url);
                        if (rawData.link) foundUrls.push(rawData.link);
                    }
                    // 3. String
                    else if (typeof rawData === 'string') {
                        // ... (без изменений парсинг строк)
                        const trimmed = rawData.trim();
                        if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
                            try { foundUrls = JSON.parse(trimmed); } catch (e) { foundUrls = [trimmed]; }
                        } else if (trimmed.startsWith('{')) {
                            try {
                                const json = JSON.parse(trimmed);
                                if (json.media_url) foundUrls.push(json.media_url);
                                if (json.url) foundUrls.push(json.url);
                            } catch (e) { }
                        } else {
                            foundUrls = trimmed.split(/[\n,]+/).map(u => u.trim());
                        }
                    }

                    // Добавляем в сет только валидные HTTP ссылки
                    foundUrls.forEach(url => {
                        if (typeof url === 'string' && url.startsWith('http')) {
                            distinctUrls.add(url);
                        }
                    });
                }

                let fileUrls = Array.from(distinctUrls);

                if (fileUrls.length === 0) {
                    skippedCount++;
                    continue;
                }

                logger.info(`📄 ID ${message.id}: найдено ссылок: ${fileUrls.length}`);

                const messageResults = [];
                let messageHasError = false;

                for (const fileUrl of fileUrls) {
                    let tempFile = null;
                    try {
                        let ext = path.extname(new URL(fileUrl).pathname).toLowerCase();

                        // Строгий фильтр для AI
                        const isPdf = ext === '.pdf';
                        const isImage = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext);

                        if (isPdf) {
                            logger.info(`   ⏩ Пропуск PDF файла: ${path.basename(fileUrl)} (отключено)`);
                            continue;
                        }

                        if (!isImage) {
                            continue;
                        }

                        if (!ext || ext.length < 2) ext = '.jpg';

                        tempFile = path.join(tempDir, `temp_${Date.now()}_${Math.random().toString(36).substr(2, 5)}${ext}`);

                        logger.info(`   ⬇️ Скачивание: ${path.basename(fileUrl)}...`);
                        await downloadFile(fileUrl, tempFile);

                        logger.info(`   🧠 Анализ IMG...`);
                        let result;
                        // Только картинки
                        result = await mediaAnalyzer.analyzeImage(tempFile);

                        result.source_url = fileUrl;
                        result.file_name = path.basename(fileUrl);

                        messageResults.push(result);

                        if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
                        await new Promise(resolve => setTimeout(resolve, 500));

                    } catch (err) {
                        logger.error(`   ❌ Ошибка: ${err.message}`);
                        messageHasError = true;
                        try { if (tempFile && fs.existsSync(tempFile)) fs.unlinkSync(tempFile); } catch (e) { }
                    }
                }

                if (messageResults.length > 0) {
                    const updateData = {
                        [config.supabase.fields.ocrData]: messageResults
                    };

                    const saveResult = await supabaseClient.updateMessage(message.id, updateData);

                    if (saveResult.success) {
                        logger.success(`   ✅ Сохранено результатов: ${messageResults.length}`);
                        processedCount++;
                    } else {
                        logger.error(`Ошибка сохранения в БД: ${saveResult.error}`);
                        errorCount++;
                    }
                } else if (messageHasError) {
                    errorCount++;
                } else {
                    skippedCount++;
                }
            }

            offset += BATCH_SIZE;
            if (processedCount > 0 && processedCount % 5 === 0) {
                logger.info(`Прогресс: обработано ${processedCount} сообщений с файлами...`);
            }
        }

        logger.success('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        logger.success('🎉 OCR АНАЛИЗ ЗАВЕРШЕН!');
        logger.success(`   Обработано: ${processedCount}`);
        logger.success(`   Пропущено: ${skippedCount}`);
        logger.success(`   Ошибок: ${errorCount}`);

    } catch (error) {
        logger.error(`Критическая ошибка OCR: ${error.message}`);
    } finally {
        const processBtn = document.getElementById('ocrBtn');
        if (processBtn) {
            processBtn.disabled = false;
            processBtn.querySelector('.btn-text').textContent = 'OCR Анализ';
        }
    }
}

// Генерация контекста за неделю
async function processContextGeneration() {
    if (!contextGenerator) {
        logger.error('Модуль генерации контекста не инициализирован');
        return;
    }

    const btn = document.getElementById('contextBtn');
    let originalText = 'Контекст (Неделя)';
    if (btn) {
        originalText = btn.querySelector('.btn-text').textContent;
        btn.disabled = true;
        btn.querySelector('.btn-text').textContent = 'Генерация...';
    }

    try {
        if (!supabaseClient.isConnected) {
            await testConnection();
        }

        // Запуск
        await contextGenerator.runWeeklyBatch();

    } catch (error) {
        logger.error(`Ошибка генерации контекста: ${error.message}`);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.querySelector('.btn-text').textContent = originalText;
        }
    }
}

/**
 * ЗАПУСК ПОЛНОГО КОНВЕЙЕРА ОБРАБОТКИ
 * Последовательно запускает: Данные -> Контекст -> AI
 */
async function runFullPipeline() {
    const runBtn = document.getElementById('runPipelineBtn');
    if (runBtn) {
        runBtn.disabled = true;
        runBtn.querySelector('.btn-text').textContent = 'ВЫПОЛНЯЮ...';
    }

    try {
        logger.info('🚀 ЗАПУСК ПОЛНОГО КОНВЕЙЕРА...');
        logger.info('========================================');

        // 1. Обработка Данных
        logger.info('👉 1/3: ОБРАБОТКА ДАННЫХ (DataProcessor)');
        await processData();
        logger.success('✅ Этап 1 завершен.');
        await new Promise(r => setTimeout(r, 2000)); // Пауза для UI

        // 2. Генерация Контекста (Недельные саммери)
        logger.info('👉 2/3: ГЕНЕРАЦИЯ КОНТЕКСТА (ContextGenerator)');
        await processContextGeneration();
        logger.success('✅ Этап 2 завершен.');
        await new Promise(r => setTimeout(r, 2000));

        // 3. AI Анализ (Задачи)
        logger.info('👉 3/3: АНАЛИЗ ЗАДАЧ (AIAnalyzer)');
        await processAIAnalysis();
        logger.success('✅ Этап 3 завершен.');

        logger.info('========================================');
        logger.success('🎉 ВЕСЬ ЦИКЛ ОБРАБОТКИ УСПЕШНО ЗАВЕРШЕН!');

    } catch (err) {
        logger.error(`💀 Аварийная остановка конвейера: ${err.message}`);
    } finally {
        if (runBtn) {
            runBtn.disabled = false;
            runBtn.querySelector('.btn-text').textContent = 'ЗАПУСТИТЬ ВСЁ';
        }
    }
}

// Автозапуск по понедельникам
async function checkMondaySchedule() {
    try {
        const now = new Date();
        const day = now.getDay(); // 1 = Mon
        const hours = now.getHours();

        // Если понедельник и время >= 9:00
        if (day === 1 && hours >= 9) {
            const todayStr = now.toISOString().split('T')[0];

            // Если в конфиге нет записи или дата отличается
            if (config.lastContextRun !== todayStr) {
                logger.info('⏰ Время автоматической генерации контекста (Понедельник 9:00+). Запуск...');

                // Ждем немного чтобы UI прогрузился
                await new Promise(resolve => setTimeout(resolve, 3000));

                await processContextGeneration();

                // Сохраняем флаг
                config.lastContextRun = todayStr;
                await ipcRenderer.invoke('save-config', config);
            }
        }
    } catch (e) {
        logger.warning(`Ошибка шедулера: ${e.message}`);
    }
}
