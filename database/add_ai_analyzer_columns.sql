-- Полная миграция для AI анализатора
-- Добавляет все необходимые колонки для двухпроходного анализа

-- 1. Колонка для типа сообщения
ALTER TABLE telegram_messages 
ADD COLUMN IF NOT EXISTS message_type TEXT;

-- 2. Колонка для уникального ID задачи
ALTER TABLE telegram_messages 
ADD COLUMN IF NOT EXISTS task_id TEXT;

-- 3. Колонка для типа связи с задачей
ALTER TABLE telegram_messages 
ADD COLUMN IF NOT EXISTS relationship_type TEXT;

-- 4. Колонка для структурированных данных задачи
ALTER TABLE telegram_messages 
ADD COLUMN IF NOT EXISTS task_data JSONB;

-- Создание индексов для оптимизации поиска (B-tree для TEXT, GIN для JSONB)
CREATE INDEX IF NOT EXISTS idx_message_type 
ON telegram_messages(message_type);

CREATE INDEX IF NOT EXISTS idx_task_id 
ON telegram_messages(task_id);

CREATE INDEX IF NOT EXISTS idx_relationship_type 
ON telegram_messages(relationship_type);

-- GIN индекс только для JSONB!
CREATE INDEX IF NOT EXISTS idx_task_data 
ON telegram_messages USING GIN (task_data);

-- Добавление комментариев для документации
COMMENT ON COLUMN telegram_messages.message_type IS 
'AI-классифицированный тип сообщения: Вопрос, Ответ, Задача, Реплика, Развернутый ответ, Отчет о выполнении задачи, Материалы к задаче, Мнение, Предложение';

COMMENT ON COLUMN telegram_messages.task_id IS 
'Уникальный ID задачи, связывающий все сообщения относящиеся к одной задаче (формат: TASK-YYYYMMDD-XXXX)';

COMMENT ON COLUMN telegram_messages.relationship_type IS 
'Тип связи сообщения с задачей: primary (основное), clarification (уточнение), materials (материалы), report (отчет), question (вопрос)';

COMMENT ON COLUMN telegram_messages.task_data IS 
'Структурированные данные о задаче (JSON): task_title, task_description, questions[], materials[], deadline, assigned_by, assigned_to, status';
