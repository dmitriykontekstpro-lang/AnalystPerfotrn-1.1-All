-- Add message_type column
ALTER TABLE telegram_messages 
ADD COLUMN IF NOT EXISTS message_type TEXT;

-- Add task_data column (JSONB for structured task information)
ALTER TABLE telegram_messages 
ADD COLUMN IF NOT EXISTS task_data JSONB;

-- Create indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_message_type 
ON telegram_messages(message_type);

CREATE INDEX IF NOT EXISTS idx_task_data 
ON telegram_messages USING GIN (task_data);

-- Add comments for documentation
COMMENT ON COLUMN telegram_messages.message_type IS 
'AI-классифицированный тип сообщения: Вопрос, Ответ, Задача, Реплика, Развернутый ответ, Отчет о выполнении задачи, Материалы к задаче, Мнение, Предложение';

COMMENT ON COLUMN telegram_messages.task_data IS 
'Структурированные данные о задаче (JSON): task_title, task_description, questions[], materials[], deadline, assigned_by, assigned_to';

