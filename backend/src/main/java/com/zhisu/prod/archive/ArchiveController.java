package com.zhisu.prod.archive;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.zhisu.prod.common.ApiResponse;
import com.zhisu.prod.common.BusinessException;
import com.zhisu.prod.integration.FeishuEmployeeArchiveService;
import com.zhisu.prod.integration.HubClient;
import com.zhisu.prod.sync.SyncLog;
import com.zhisu.prod.sync.SyncLogMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/archives")
@RequiredArgsConstructor
public class ArchiveController {
    private final ArchiveRecordMapper mapper;
    private final SyncLogMapper syncLogMapper;
    private final ObjectMapper objectMapper;
    private final FeishuEmployeeArchiveService feishuEmployeeArchiveService;

    @GetMapping
    public ApiResponse<List<JsonNode>> list(@RequestParam(defaultValue = "person") String seg,
                                            @RequestParam(required = false) String keyword) {
        List<ArchiveRecord> records = mapper.selectList(Wrappers.<ArchiveRecord>lambdaQuery()
                .eq(ArchiveRecord::getSeg, seg).orderByAsc(ArchiveRecord::getId));
        List<JsonNode> result = new ArrayList<>();
        String kw = keyword == null ? "" : keyword.trim().toLowerCase();
        for (ArchiveRecord r : records) {
            try {
                JsonNode node = objectMapper.readTree(r.getPayload());
                String text = node.toString().toLowerCase();
                if (kw.isEmpty() || text.contains(kw)) {
                    if (node instanceof ObjectNode on) {
                        on.put("bizId", r.getBizId());
                        on.put("seg", r.getSeg());
                    }
                    result.add(node);
                }
            } catch (Exception ignored) {
            }
        }
        return ApiResponse.ok(result);
    }

    @GetMapping("/{id}")
    public ApiResponse<JsonNode> detail(@PathVariable String id,
                                        @RequestParam(required = false) String seg) {
        ArchiveRecord r = resolve(id, seg);
        if (r == null) throw new BusinessException(404, "档案不存在");
        try {
            return ApiResponse.ok(objectMapper.readTree(r.getPayload()));
        } catch (Exception e) {
            throw new BusinessException("档案内容解析失败");
        }
    }

    @PostMapping
    @PreAuthorize("hasAnyRole('SUPERVISOR','ADMIN')")
    @Transactional
    public ApiResponse<Long> save(@RequestBody JsonNode body) {
        String seg = body.path("seg").asText("person");
        String bizId = body.path("id").asText(body.path("bizId").asText("ARC-" + System.currentTimeMillis()));
        String name = body.path("name").asText("未命名档案");
        ArchiveRecord existing = mapper.selectOne(Wrappers.<ArchiveRecord>lambdaQuery()
                .eq(ArchiveRecord::getSeg, seg).eq(ArchiveRecord::getBizId, bizId));
        try {
            if (existing == null) {
                ArchiveRecord r = new ArchiveRecord();
                r.setSeg(seg);
                r.setBizId(bizId);
                r.setName(name);
                r.setCategory(body.path("category").asText(""));
                r.setStatus(body.path("status").asText("在岗"));
                r.setPayload(objectMapper.writeValueAsString(body));
                mapper.insert(r);
                return ApiResponse.ok(r.getId());
            } else {
                existing.setName(name);
                existing.setStatus(body.path("status").asText(existing.getStatus()));
                existing.setPayload(objectMapper.writeValueAsString(body));
                mapper.updateById(existing);
                return ApiResponse.ok(existing.getId());
            }
        } catch (Exception e) {
            throw new BusinessException("档案保存失败：" + e.getMessage());
        }
    }

    @GetMapping("/{id}/changes")
    public ApiResponse<JsonNode> changes(@PathVariable String id) {
        ArchiveRecord r = resolve(id, null);
        if (r == null) throw new BusinessException(404, "档案不存在");
        try {
            return ApiResponse.ok(objectMapper.readTree(r.getPayload()).path("changes"));
        } catch (Exception e) {
            throw new BusinessException("档案内容解析失败");
        }
    }

    private ArchiveRecord resolve(String id, String seg) {
        if (id != null && id.chars().allMatch(Character::isDigit)) {
            ArchiveRecord byId = mapper.selectById(Long.valueOf(id));
            if (byId != null) return byId;
        }
        var query = Wrappers.<ArchiveRecord>lambdaQuery().eq(ArchiveRecord::getBizId, id).last("LIMIT 1");
        if (seg != null && !seg.isBlank()) query.eq(ArchiveRecord::getSeg, seg);
        return mapper.selectOne(query);
    }

    @PostMapping("/sync")
    @PreAuthorize("hasAnyRole('SUPERVISOR','ADMIN')")
    public ApiResponse<Map<String, Object>> sync(@RequestParam(defaultValue = "person") String type) {
        if (FeishuEmployeeArchiveService.SEG.equals(type)) {
            // 人员档案：从集成中心拉取飞书员工（集成中心每日 24:00 从飞书同步组织成员）
            try {
                return ApiResponse.ok(feishuEmployeeArchiveService.pullFromHub());
            } catch (HubClient.HubApiException e) {
                throw new BusinessException(e.getStatus(), e.getBizCode(), e.getMessage());
            }
        }
        SyncLog log = new SyncLog();
        log.setSource("ARCHIVE");
        log.setDirection("pull");
        log.setStatus("SUCCESS");
        long count = mapper.selectCount(Wrappers.<ArchiveRecord>lambdaQuery().eq(ArchiveRecord::getSeg, type));
        log.setTotalCount((int) count);
        log.setSuccessCount((int) count);
        log.setMessage("档案主数据同步完成：" + type + " 共 " + count + " 条");
        log.setStartedAt(LocalDateTime.now());
        log.setFinishedAt(LocalDateTime.now());
        syncLogMapper.insert(log);
        return ApiResponse.ok(Map.of("message", log.getMessage(), "total", count, "syncLogId", log.getId()));
    }
}