-- Add task_id column for linking related messages
ALTER TABLE telegram_messages 
ADD COLUMN IF NOT EXISTS task_id TEXT;

-- Create index for task_id
CREATE INDEX IF NOT EXISTS idx_task_id 
ON telegram_messages(task_id);

-- Add comment
COMMENT ON COLUMN telegram_messages.task_id IS 
'Уникальный ID задачи, связывающий все сообщения относящиеся к одной задаче (формат: TASK-YYYYMMDD-XXXX)';
