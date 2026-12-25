package com.zhisu.prod.integration;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.zhisu.prod.common.BusinessException;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 必实接口：
 * GET  /integrations/injection-statistics-mes/{entity}?since=&limit=  游标增量
 * POST /integrations/injection-statistics-mes/{entity}                写入并返回 id
 */
@RestController
@RequestMapping("/integrations/injection-statistics-mes/{entity}")
@PreAuthorize("hasRole('INTEGRATION')")
@RequiredArgsConstructor
public class IntegrationDataController {
    private final IntegrationEntityRecordMapper mapper;
    private final ObjectMapper objectMapper;

    @GetMapping
    public Map<String, Object> list(@PathVariable String entity,
                                    @RequestParam(required = false, defaultValue = "0") String since,
                                    @RequestParam(required = false, defaultValue = "100") String limit) {
        validateEntity(entity);
        long cursor = parseSince(since);
        int size = parseLimit(limit);
        LambdaQueryWrapper<IntegrationEntityRecord> q = Wrappers.<IntegrationEntityRecord>lambdaQuery()
                .eq(IntegrationEntityRecord::getEntity, entity)
                .gt(IntegrationEntityRecord::getId, cursor)
                .orderByAsc(IntegrationEntityRecord::getId)
                .last("LIMIT " + size);
        List<IntegrationEntityRecord> rows = mapper.selectList(q);
        List<Map<String, Object>> data = new ArrayList<>();
        Long lastId = null;
        for (IntegrationEntityRecord row : rows) {
            lastId = row.getId();
            data.add(toItem(row));
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("data", data);
        body.put("nextCursor", lastId == null ? null : String.valueOf(lastId));
        body.put("hasMore", rows.size() >= size);
        return body;
    }

    @PostMapping
    public Map<String, Object> write(@PathVariable String entity, @RequestBody JsonNode payload) {
        validateEntity(entity);
        if (payload == null || payload.isNull() || !payload.isObject()) {
            throw new BusinessException(400, "INTEG-2001", "请求体必须是 JSON 对象");
        }
        try {
            IntegrationEntityRecord record = new IntegrationEntityRecord();
            record.setEntity(entity);
            record.setPayload(objectMapper.writeValueAsString(payload));
            record.setCreatedAt(LocalDateTime.now());
            record.setUpdatedAt(LocalDateTime.now());
            mapper.insert(record);
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("id", record.getId());
            result.put("entity", entity);
            return result;
        } catch (Exception e) {
            throw new BusinessException(500, "INTEG-2001", "写入失败");
        }
    }

    private Map<String, Object> toItem(IntegrationEntityRecord row) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("id", row.getId());
        try {
            JsonNode node = objectMapper.readTree(row.getPayload());
            if (node != null && node.isObject()) {
                ObjectNode obj = (ObjectNode) node;
                obj.put("id", row.getId());
                @SuppressWarnings("unchecked")
                Map<String, Object> converted = objectMapper.convertValue(obj, LinkedHashMap.class);
                item.putAll(converted);
            } else {
                item.put("value", node);
            }
        } catch (Exception e) {
            item.put("value", row.getPayload());
        }
        item.put("createdAt", row.getCreatedAt() == null ? null : row.getCreatedAt().toString());
        return item;
    }

    private void validateEntity(String entity) {
        if (entity == null || !entity.matches("^[A-Za-z0-9_-]{1,100}$")) {
            throw new BusinessException(400, "INTEG-2001", "entity 名称无效");
        }
    }

    private long parseSince(String since) {
        if (since == null || since.isBlank()) return 0L;
        try {
            long value = Long.parseLong(since.trim());
            return Math.max(0L, value);
        } catch (NumberFormatException e) {
            throw new BusinessException(400, "INTEG-2001", "since 游标无效");
        }
    }

    private int parseLimit(String limit) {
        if (limit == null || limit.isBlank()) return 100;
        try {
            int value = Integer.parseInt(limit.trim());
            if (value <= 0) return 100;
            return Math.min(value, 500);
        } catch (NumberFormatException e) {
            throw new BusinessException(400, "INTEG-2001", "limit 参数无效");
        }
    }
}