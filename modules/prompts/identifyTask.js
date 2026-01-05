/**
 * Промпт для ПРОХОДА А (BATCH): Пакетная идентификация задач за ДЕНЬ
 * Модель: gpt-4o
 */

const SYSTEM_PROMPT = `Ты - AI-координатор. Твоя цель: Сгруппировать сообщения в задачи.
ВХОД: Лог чата за день (ID | Автор | Текст).

ПРАВИЛА:
1. Ищи обсуждения конкретных рабочих задач.
2. Игнорируй флуд, приветствия ("привет", "как дела").
3. Для каждого сообщения определи:
   - task_id: Уникальный ID задачи. Если это новая задача - придумай ID (TASK-YYYYMMDD-HHMM). Если продолжение - используй тот же ID.
   - type: Роль сообщения (primary - суть/старт, clarification - обсуждение, materials - файлы/ссылки, report - отчет).

ВЫВОД (JSON):
{
  "msg_id": { "task_id": "TASK-...", "type": "primary|..." },
  ...
}
Только JSON.`;

/**
 * Создает компактный промпт (Text Log) для экономии токенов
 */
function createUserPrompt(dailyCluster) {
    if (!dailyCluster || !dailyCluster.messages) return "No data.";

    let log = `DATE: ${dailyCluster.date}\nLOG FORMAT: [ID] Sender (Role): Text {Attachments}\n\n`;

    dailyCluster.messages.forEach(msg => {
        // Эвристика: пропускаем совсем пустые
        if ((!msg.text || msg.text.trim().length < 2) && (!msg.attached_files || msg.attached_files.length === 0)) return;

        const id = msg.id;
        // Сокращаем имена: Dmitry Sytai -> D.Sytai
        const parts = (msg.sender || 'Unk').replace(/[^a-zA-Zа-яА-Я ]/g, '').split(' ');
        const shortName = parts.length > 1 ? `${parts[0][0]}.${parts[1]}` : parts[0];

        // Роль одной буквой
        const role = msg.role === 'manager' ? '(M)' : msg.role === 'worker' ? '(W)' : '';

        // Текст в одну строку, обрезаем до 300
        const text = (msg.text || '').replace(/\n/g, ' ').substring(0, 300);
        const files = msg.attached_files && msg.attached_files.length ? ` {FILES:${msg.attached_files.length}}` : '';

        log += `[${id}] ${shortName}${role}: ${text}${files}\n`;
    });

    return log + "\n\nANALYZE THIS LOG AND RETURN JSON.";
}

/**
 * Валидация ответа
 */
function validateIdentification(data) {
    if (typeof data !== 'object' || data === null) return { valid: false, error: "Must be an object" };
    // Простая проверка структуры
    for (const [key, val] of Object.entries(data)) {
        if (!val.task_id || !val.type) return { valid: false, error: `Invalid entry for ${key}` };
    }
    return { valid: true };
}

module.exports = {
    SYSTEM_PROMPT,
    createUserPrompt,
    validateIdentification
};
