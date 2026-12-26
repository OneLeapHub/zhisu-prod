package com.zhisu.prod.plan;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface PlanWorkOrderMapper extends BaseMapper<PlanWorkOrder> {
    @Select("SELECT * FROM plan_work_order WHERE plan_wo_no = #{planWoNo} LIMIT 1")
    PlanWorkOrder findAnyByNo(@Param("planWoNo") String planWoNo);

    @Select("SELECT * FROM plan_work_order WHERE external_id = #{externalId} LIMIT 1")
    PlanWorkOrder findAnyByExternalId(@Param("externalId") String externalId);

    /** 旧数据没有 external_id 时，按工单号+物料/名称兜底匹配并补上 external_id */
    @Select("SELECT * FROM plan_work_order WHERE external_id IS NULL AND plan_wo_no = #{planWoNo} AND (material = #{material} OR name = #{name}) LIMIT 1")
    PlanWorkOrder findLegacy(@Param("planWoNo") String planWoNo, @Param("material") String material, @Param("name") String name);

    @Select("SELECT * FROM plan_work_order")
    java.util.List<PlanWorkOrder> selectAllAny();

    @Delete("DELETE FROM plan_work_order WHERE id = #{id}")
    int hardDeleteById(@Param("id") Long id);
}