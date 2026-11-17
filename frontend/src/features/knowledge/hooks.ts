/** Topic article (built in the background; polled while it is being written) and topic questions. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { ArticleLanguage, TopicAnswer, TopicArticle } from '../../types';

export const articleKey = (topicId: string, language: ArticleLanguage) => ['topic-article', topicId, language] as const;

export const useTopicArticle = (topicId: string, language: ArticleLanguage) =>
  useQuery({
    queryKey: articleKey(topicId, language),
    queryFn: () => api.get<TopicArticle>(`/syllabus/topics/${topicId}/article?language=${language}`),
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
    mutationFn: (body: { language: ArticleLanguage; refresh?: boolean }) =>
      api.post<{ status: string; language: ArticleLanguage }>(`/syllabus/topics/${topicId}/article`, body),
    onSuccess: (_, body) => void qc.invalidateQueries({ queryKey: articleKey(topicId, body.language) }),
  });
}

export const useAskTopic = (topicId: string) =>
  useMutation({
    mutationFn: (body: { question: string; language: ArticleLanguage }) =>
      api.post<TopicAnswer>(`/syllabus/topics/${topicId}/ask`, body),
  });
