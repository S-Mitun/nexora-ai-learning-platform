/** Topic article (built in the background; polled while it is being written) and topic questions. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { ArticleLanguage, ArticleLevel, TopicAnswer, TopicArticle } from '../../types';

export const articleKey = (topicId: string, language: ArticleLanguage, level: ArticleLevel) =>
  ['topic-article', topicId, language, level] as const;

export const useTopicArticle = (topicId: string, language: ArticleLanguage, level: ArticleLevel = 'moderate') =>
  useQuery({
    queryKey: articleKey(topicId, language, level),
    queryFn: () => api.get<TopicArticle>(`/syllabus/topics/${topicId}/article?language=${language}&level=${level}`),
    enabled: Boolean(topicId),
    refetchInterval: (query) => {
      const d = query.state.data;
      if (d?.status === 'generating') return 3000;
      return d?.models?.deepening ? 8000 : false;
    },
  });

export function useBuildArticle(topicId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { language: ArticleLanguage; level: ArticleLevel; refresh?: boolean }) =>
      api.post<{ status: string; language: ArticleLanguage }>(`/syllabus/topics/${topicId}/article`, body),
    onSuccess: (_, body) => void qc.invalidateQueries({ queryKey: articleKey(topicId, body.language, body.level) }),
  });
}

export const useAskTopic = (topicId: string) =>
  useMutation({
    mutationFn: (body: { question: string; language: ArticleLanguage; level: ArticleLevel }) =>
      api.post<TopicAnswer>(`/syllabus/topics/${topicId}/ask`, body),
  });
