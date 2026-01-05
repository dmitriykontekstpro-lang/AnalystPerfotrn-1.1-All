const { createClient } = require('@supabase/supabase-js');

// Вспомогательная функция для повторов
async function retryOperation(operation, maxRetries = 3, delay = 2000, logger = null) {
    for (let i = 0; i < maxRetries; i++) {
        try {
            return await operation();
        } catch (error) {
            const isLastAttempt = i === maxRetries - 1;
            // Логируем только сетевые ошибки для повтора
            const isNetworkError = error.message.includes('fetch') || error.message.includes('network') || error.message.includes('QUIC');

            if (!isNetworkError && !error.message.includes('50')) { // 50x errors
                // Если ошибка логическая (например 400 Bad Request), нет смысла повторять
                // Но 'fetch failed' - это сетевая
            }

            if (isLastAttempt) throw error;

            if (logger) {
                logger.warning(`⚠️ Сбой сети (${error.message}). Повтор ${i + 1}/${maxRetries} через ${delay / 1000} сек...`);
            }
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
}

class SupabaseClient {
    constructor(config, logger) {
        this.config = config;
        this.logger = logger;
        this.client = null;
        this.isConnected = false;
    }

    async connect() {
        try {
            if (!this.config.supabase.url || !this.config.supabase.anonKey) {
                throw new Error('Supabase URL или Anon Key не настроены');
            }

            this.logger.info('Подключение к Supabase...');
            this.logger.debug('URL:', { url: this.config.supabase.url });

            // Передаем опции для улучшения стабильности
            this.client = createClient(
                this.config.supabase.url,
                this.config.supabase.anonKey,
                {
                    auth: { persistSession: false },
                    global: {
                        headers: { 'x-application-name': 'telegram-analyzer' }
                    }
                }
            );

            // Тест подключения с повторами
            await retryOperation(async () => {
                const { data, error } = await this.client
                    .from(this.config.supabase.tableName)
                    .select('count', { count: 'exact', head: true });
                if (error) throw error;
                return data;
            }, 3, 1000, this.logger);

            this.isConnected = true;
            this.logger.success('Успешно подключено к Supabase');
            this.logger.debug('Таблица:', { table: this.config.supabase.tableName });

            return { success: true };
        } catch (error) {
            this.isConnected = false;
            this.logger.error(`Ошибка подключения: ${error.message}`);
            this.logger.debug('Детали ошибки:', error);
            return { success: false, error: error.message };
        }
    }

    async getMessagesBatch(offset = 0, limit = 100, onlyUnprocessed = true) {
        return retryOperation(async () => {
            if (!this.client) throw new Error('Сначала необходимо подключиться');

            let query = this.client
                .from(this.config.supabase.tableName)
                .select('*')
                .order(this.config.supabase.fields.timestamp, { ascending: true });

            if (onlyUnprocessed) {
                const fields = this.config.supabase.fields;
                query = query.or(`${fields.role}.is.null,${fields.dailyCluster}.is.null,${fields.weeklyCluster}.is.null,${fields.contentTypes}.is.null`);
            }

            const { data, error } = await query.range(offset, offset + limit - 1);

            if (error) throw error;

            return { success: true, data, hasMore: data.length === limit };
        }, 3, 2000, this.logger).catch(err => {
            this.logger.error(`Ошибка загрузки батча (после повторов): ${err.message}`);
            return { success: false, error: err.message };
        });
    }

    async getTotalCount(onlyUnprocessed = true) {
        return retryOperation(async () => {
            if (!this.client) throw new Error('Сначала необходимо подключиться');

            let query = this.client
                .from(this.config.supabase.tableName)
                .select('*', { count: 'exact', head: true });

            if (onlyUnprocessed) {
                const fields = this.config.supabase.fields;
                query = query.or(`${fields.role}.is.null,${fields.dailyCluster}.is.null,${fields.weeklyCluster}.is.null,${fields.contentTypes}.is.null`);
            }

            const { count, error } = await query;
            if (error) throw error;

            return { success: true, count };
        }, 3, 2000, this.logger).catch(err => {
            this.logger.error(`Ошибка подсчета: ${err.message}`);
            return { success: false, error: err.message };
        });
    }

    async updateMessage(messageId, updates) {
        return retryOperation(async () => {
            if (!this.client) throw new Error('Сначала необходимо подключиться');

            // this.logger.debug(`Обновление сообщения ${messageId}...`);

            const { data, error } = await this.client
                .from(this.config.supabase.tableName)
                .update(updates)
                .eq(this.config.supabase.fields.id, messageId)
                .select();

            if (error) throw error;
            return { success: true, data };
        }, 3, 1000, this.logger).catch(err => {
            this.logger.error(`Ошибка обновления ID ${messageId}: ${err.message}`);
            return { success: false, error: err.message };
        });
    }

    async batchUpdate(updates, batchSize = 100) {
        try {
            if (!this.client) {
                throw new Error('Сначала необходимо подключиться');
            }

            this.logger.info(`Запуск пакетного обновления для ${updates.length} записей...`);
            this.logger.info(`Размер батча: ${batchSize} записей`);

            let successCount = 0;
            let errorCount = 0;

            for (let i = 0; i < updates.length; i += batchSize) {
                const batch = updates.slice(i, i + batchSize);
                const batchNumber = Math.floor(i / batchSize) + 1;
                const totalBatches = Math.ceil(updates.length / batchSize);

                this.logger.info(`📦 Батч ${batchNumber}/${totalBatches}: обработка ${batch.length} записей...`);

                for (const update of batch) {
                    const result = await this.updateMessage(update.id, update.data);
                    if (result.success) {
                        successCount++;
                    } else {
                        errorCount++;
                    }
                }

                // Сообщаем о прогрессе
                const processed = Math.min(i + batchSize, updates.length);
                this.logger.success(`✅ Сохранено ${processed}/${updates.length} записей`);

                // Небольшая пауза
                await new Promise(resolve => setTimeout(resolve, 50));
            }

            this.logger.success(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
            this.logger.success(`✅ Обновлено успешно: ${successCount}`);
            if (errorCount > 0) {
                this.logger.warning(`⚠️ Ошибок: ${errorCount}`);
            }

            return { success: true, successCount, errorCount };
        } catch (error) {
            this.logger.error(`Ошибка пакетного обновления: ${error.message}`);
            return { success: false, error: error.message };
        }
    }
}

module.exports = SupabaseClient;
