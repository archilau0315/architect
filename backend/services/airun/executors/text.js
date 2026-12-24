/**
 * airun · 文本执行器（chat）
 * 只做"调厂商 → 收敛成果"，出口校验与落库在内核里统一处理
 */
const adapters = require('../../../providers');
const { guardMoney } = require('../../factGuardService');

async function run(job, input, provider, apiKey) {
  const result = await adapters.chat(provider, apiKey, {
    model: job.model,
    messages: input.messages,
    temperature: input.temperature,
    maxTokens: input.maxTokens,
    jsonMode: input.jsonMode
  });

  let chatText = result.text;
  if (input.useKnowledge) {
    chatText = guardMoney(chatText, JSON.stringify(input.messages || [])).text;
  }

  return {
    output: {
      text: chatText,
      finishReason: result.finishReason,
      citations: Array.isArray(input.knowledgeCitations) ? input.knowledgeCitations : [],
      skills: Array.isArray(input.knowledgeSkills) ? input.knowledgeSkills : []
    },
    usage: result.usage || null
  };
}

module.exports = { run };
