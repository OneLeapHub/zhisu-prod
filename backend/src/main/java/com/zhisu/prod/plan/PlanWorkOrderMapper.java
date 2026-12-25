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

    @Delete("DELETE FROM plan_work_order WHERE id = #{id}")
    int hardDeleteById(@Param("id") Long id);
}