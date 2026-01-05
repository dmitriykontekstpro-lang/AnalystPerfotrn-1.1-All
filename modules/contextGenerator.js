const { createClient } = require('@supabase/supabase-js');
const contextPrompt = require('./prompts/contextAnalysis');

class ContextGenerator {
    constructor(supabaseClient, openAIConfig, logger) {
        this.supabase = supabaseClient;
        this.openAIConfig = openAIConfig;
        this.logger = logger;
    }

    /**
     * Вспомогательный метод: получить номер недели и год из даты
     * Возвращает строку вида "2023-W40"
     */
    getWeekKey(dateObj) {
        const d = new Date(Date.UTC(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()));
        const dayNum = d.getUTCDay() || 7;
        d.setUTCDate(d.getUTCDate() + 4 - dayNum);
        const year = d.getUTCFullYear();
        const weekNo = Math.ceil((((d - new Date(Date.UTC(year, 0, 1))) / 86400000) + 1) / 7);
        return `${year}-W${weekNo.toString().padStart(2, '0')}`;
    }

    /**
     * Генерация контекста через OpenAI на основе кластеров
     */
    async generateContext(clusterData) {
        if (!clusterData) return null;

        // clusterData может быть массивом или строкой. Превращаем в строку.
        let contentInput = clusterData;
        if (Array.isArray(clusterData)) {
            contentInput = clusterData.join('\n');
        } else if (typeof clusterData === 'object') {
            contentInput = JSON.stringify(clusterData, null, 2);
        }

        const response = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${this.openAIConfig.apiKey}`
            },
            body: JSON.stringify({
                model: 'gpt-4o',
                messages: [
                    { role: 'system', content: contextPrompt.CONTEXT_SYSTEM_PROMPT },
                    { role: 'user', content: `Массив событий недели:\n\n${contentInput}` }
                ],
                temperature: 0.5,
                max_tokens: 1000
            })
        });

        if (!response.ok) {
            throw new Error(`OpenAI Error: ${response.statusText} (${response.status})`);
        }

        const data = await response.json();
        return data.choices[0].message.content;
    }

    /**
     * Итерация по истории недель (ЦИКЛ)
     */
    async runWeeklyBatch(saveToDb = true, saveToCsv = true) {
        this.logger.info('🔄 Запуск циклического анализа истории...');

        // Получаем имя поля времени из конфига (обычно 'sent_at' или 'created_at')
        const timeField = this.supabase.config.supabase.fields.timestamp || 'sent_at';

        // 1. Получаем все сообщения, у которых есть weekly_cluster
        this.logger.debug(`Запрос истории с полем времени: ${timeField}`);

        const { data: messages, error } = await this.supabase.client
            .from(this.supabase.config.supabase.tableName)
            .select('*')
            .not('weekly_cluster', 'is', null)
            .order(timeField, { ascending: true }); // Используем правильное поле

        if (error) throw new Error(`Ошибка загрузки истории: ${error.message}`);
        if (!messages || messages.length === 0) {
            this.logger.warning('Нет сообщений с weekly_cluster.');
            return;
        }

        // 2. Группируем по неделям
        const weeksMap = new Map(); // Key: "2023-W01", Value: [msgs...]

        messages.forEach(msg => {
            // Берем дату из правильного поля, или created_at как фолбэк
            const dateVal = msg[timeField] || msg.created_at;
            const date = new Date(dateVal);
            const key = this.getWeekKey(date);
            if (!weeksMap.has(key)) weeksMap.set(key, []);
            weeksMap.get(key).push(msg);
        });

        // Сортируем недели по порядку
        const sortedWeekKeys = Array.from(weeksMap.keys()).sort();

        this.logger.info(`Найдено активных недель: ${sortedWeekKeys.length}`);

        // 3. ЦИКЛ по неделям
        for (const weekKey of sortedWeekKeys) {
            const weekMsgs = weeksMap.get(weekKey);

            // Берем ПОСЛЕДНЕЕ сообщение недели как источник истины
            const lastMsg = weekMsgs[weekMsgs.length - 1];

            const clusterData = lastMsg.weekly_cluster;
            if (!clusterData) continue;

            // Время последнего сообщения для поиска следующего
            const lastMsgTime = lastMsg[timeField] || lastMsg.created_at;

            const { data: nextMsgs, error: nextErr } = await this.supabase.client
                .from(this.supabase.config.supabase.tableName)
                .select('*')
                .gt(timeField, lastMsgTime) // Используем правильное поле
                .order(timeField, { ascending: true })
                .limit(1);

            if (nextErr) {
                this.logger.error(`Ошибка поиска след. сообщения: ${nextErr.message}`);
                continue;
            }

            if (!nextMsgs || nextMsgs.length === 0) {
                // Мы дошли до конца истории (будущего нет)
                this.logger.info(`Неделя ${weekKey}: Следующих сообщений пока нет. Пропуск.`);
                this.logger.info(`(Это последняя доступная неделя)`);
                continue;
            }

            const targetMsg = nextMsgs[0];

            // ПРОВЕРКА: Если контекст уже есть, не тратим деньги (если только не форс)
            if (targetMsg.letter_kontekst && targetMsg.letter_kontekst.length > 5) {
                this.logger.debug(`Неделя ${weekKey}: Контекст уже существует в ID ${targetMsg.id}. Пропуск.`);
                continue;
            }

            this.logger.info(`📝 Обработка недели ${weekKey} -> Запись в ID ${targetMsg.id}...`);

            // ГЕНЕРАЦИЯ с попытками (Retry Loop)
            let success = false;
            let attempts = 0;

            while (!success && attempts < 3) {
                attempts++;
                try {
                    const contextText = await this.generateContext(clusterData);

                    // ЗАПИСЬ В БД и CSV (только если генерация успешна)
                    if (contextText) {
                        if (saveToDb) {
                            const { error: upErr } = await this.supabase.client
                                .from(this.supabase.config.supabase.tableName)
                                .update({ letter_kontekst: contextText })
                                .eq('id', targetMsg.id);
                            if (upErr) throw upErr;
                            this.logger.success(`   ✅ Сохранено в БД (ID: ${targetMsg.id})`);
                        }

                        if (saveToCsv) {
                            const weekEnd = new Date(lastMsgTime);
                            const weekStart = new Date(weekEnd);
                            weekStart.setDate(weekEnd.getDate() - 6);
                            await this.appendContextToStorage(contextText, weekStart, weekEnd);
                        }

                        success = true; // Выходим из цикла повторов
                    }

                    // Задержка между успешными запросами
                    await new Promise(r => setTimeout(r, 5000));

                } catch (e) {
                    // Обработка лимитов (429)
                    if (e.message && e.message.includes('429')) {
                        this.logger.warning(`   ⏳ Превышен лимит OpenAI (429). Попытка ${attempts}/3. Пауза 60 сек...`);
                        await new Promise(r => setTimeout(r, 60000));
                        // Идем на следующий круг while
                    } else {
                        // Другая ошибка - логируем и выходим (не мучаем)
                        this.logger.error(`   ❌ Ошибка обработки недели ${weekKey}: ${e.message}`);
                        break;
                    }
                }
            }
        }

        this.logger.success('🏁 Цикл обработки истории завершен.');
    }

    async appendContextToStorage(text, start, end) {
        const BUCKET = 'reports';
        const FILE_NAME = 'kontekst.csv';

        try {
            const { data: existingData, error: downloadError } = await this.supabase.client
                .storage
                .from(BUCKET)
                .download(FILE_NAME);

            let csvContent = '';

            // Если ошибка 400 - возможно нет бакета. Логируем понятнее.
            if (downloadError) {
                // Пытаемся понять, это отсутствие файла или бакета
                const msg = downloadError.message || '';
                if (msg.includes('Bucket not found') || (downloadError.statusCode === '400' && !msg)) {
                    // Бакет может не существовать
                    // this.logger.info('Примечание: Возможно, бакет "reports" не создан. Файл CSV не будет сохранен.');
                    // Продолжаем, создавая контент, но upload может упасть
                }
                csvContent = 'Week_Start;Week_End;Summary\n';
            } else {
                csvContent = await existingData.text();
                if (!csvContent.endsWith('\n')) csvContent += '\n';
            }

            const cleanText = text.replace(/;/g, ',').replace(/\n/g, ' ').replace(/"/g, '""');
            const sDate = start.toISOString().split('T')[0];
            const eDate = end.toISOString().split('T')[0];

            const newRow = `${sDate};${eDate};"${cleanText}"\n`;

            const { error: uploadError } = await this.supabase.client
                .storage
                .from(BUCKET)
                .upload(FILE_NAME, csvContent + newRow, {
                    contentType: 'text/csv',
                    upsert: true
                });

            if (!uploadError) {
                this.logger.success('   ✅ CSV обновлен');
            } else {
                // Не спамим красным, если бакета нет, просто варнинг один раз
                // this.logger.warning(`Не удалось записать CSV: ${uploadError.message}`);
                throw uploadError;
            }

        } catch (e) {
            // Логируем как warning чтобы не пугать юзера красным, это не критично
            this.logger.warning(`Storage (CSV) пропущен: ${e.message}`);
        }
    }
}

module.exports = ContextGenerator;
